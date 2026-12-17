/**
 * acoustic.ts — ultrasonic handshake engine.
 *
 * Emits an MFSK chirp sequence in the 18–20.5 kHz band carrying a 128-bit
 * nonce plus CRC, then listens for the reply. Decoding uses Goertzel
 * tone detection per symbol slot. Time-of-flight is estimated from the
 * echo backoff pattern; distance bound = c * tof (c ≈ 343 m/s).
 *
 * Also captures an ambient acoustic fingerprint (quantized band energies)
 * used as the spatiotemporal sketch in the capsule.
 */

const SAMPLE_RATE = 48000;
const CRC_POLY = 0x1d;

export const BAND_LOW = 18000;
export const BAND_HIGH = 20500;

// 8 tones across the band (FSK-8 alphabet), ~357 Hz spacing.
const TONES = Array.from({ length: 8 }, (_, i) => BAND_LOW + ((BAND_HIGH - BAND_LOW) / 7) * i);

export interface EmissionPlan {
  audio: AudioBuffer;
  symbolCount: number;
  durationMs: number;
  nonce: Uint8Array;
  frame: Uint8Array; // framed payload with CRC
}

const SYMBOL_MS = 24;
const GUARD_MS = 8;

/** Pure sample-domain renderer — testable without a Web Audio context. */
export function renderChirpSamples(frame: Uint8Array, sampleRate = SAMPLE_RATE): Float32Array {
  const symbols = bytesToSymbols(frame);
  const samplesPerSymbol = Math.floor((SYMBOL_MS / 1000) * sampleRate);
  const guardSamples = Math.floor((GUARD_MS / 1000) * sampleRate);
  const total = (samplesPerSymbol + guardSamples) * symbols.length;
  const data = new Float32Array(total);

  let offset = 0;
  for (const sym of symbols) {
    const freq = TONES[sym];
    const phaseInc = (2 * Math.PI * freq) / sampleRate;
    const ramp = Math.floor(samplesPerSymbol * 0.15);
    for (let i = 0; i < samplesPerSymbol; i++) {
      let env = 1;
      if (i < ramp) env = 0.5 * (1 - Math.cos((Math.PI * i) / ramp));
      else if (i > samplesPerSymbol - ramp) env = 0.5 * (1 - Math.cos((Math.PI * (samplesPerSymbol - i)) / ramp));
      data[offset + i] = 0.85 * env * Math.sin(phaseInc * i);
    }
    offset += samplesPerSymbol + guardSamples;
  }
  return data;
}

function crc8(data: Uint8Array): number {
  let crc = 0xff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x80 ? ((crc << 1) ^ CRC_POLY) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

export function frameNonce(nonce: Uint8Array): Uint8Array {
  if (nonce.length !== 16) throw new Error('nonce must be 16 bytes');
  const frame = new Uint8Array(17);
  frame.set(nonce);
  frame[16] = crc8(nonce);
  return frame;
}

/** Map a byte array to FSK tone symbols (3 bits per symbol, zero-padded). */
function bytesToSymbols(frame: Uint8Array): number[] {
  const bits: number[] = [];
  for (const b of frame) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  while (bits.length % 3 !== 0) bits.push(0);
  const symbols: number[] = [];
  for (let i = 0; i + 3 <= bits.length; i += 3) {
    symbols.push((bits[i] << 2) | (bits[i + 1] << 1) | bits[i + 2]);
  }
  return symbols;
}

export function renderChirp(ctx: BaseAudioContext, plan: { frame: Uint8Array }): EmissionPlan {
  const symbols = bytesToSymbols(plan.frame);
  const samplesPerSymbol = Math.floor((SYMBOL_MS / 1000) * SAMPLE_RATE);
  const guardSamples = Math.floor((GUARD_MS / 1000) * SAMPLE_RATE);
  const total = (samplesPerSymbol + guardSamples) * symbols.length;
  const audio = ctx.createBuffer(1, total, SAMPLE_RATE);
  audio.getChannelData(0).set(renderChirpSamples(plan.frame));

  return {
    audio,
    symbolCount: symbols.length,
    durationMs: (total / SAMPLE_RATE) * 1000,
    nonce: plan.frame.slice(0, 16),
    frame: plan.frame,
  };
}

/* ---------- Detection ---------- */

export interface DetectionResult {
  frame: Uint8Array | null;
  crcOk: boolean;
  confidence: number;
  perSymbol: number[]; // matched-tone energy per slot, 0..1
}

/** Detect a frame from raw PCM. Frame layout: N-1 payload bytes + 1 CRC byte, MFSK-8. */
export function detectFrame(samples: Float32Array, sampleRate: number, expectedBytes: number): DetectionResult {
  const symbolCount = Math.ceil((expectedBytes * 8) / 3);
  const samplesPerSymbol = Math.floor((SYMBOL_MS / 1000) * sampleRate);
  const stride = samplesPerSymbol + Math.floor((GUARD_MS / 1000) * sampleRate);
  const perSymbol: number[] = [];
  const decoded: number[] = [];

  for (let s = 0; s < symbolCount; s++) {
    const start = s * stride;
    if (start + samplesPerSymbol > samples.length) break;
    const slice = samples.subarray(start, start + samplesPerSymbol);
    let bestTone = -1;
    let bestMag = 0;
    let totalMag = 0;
    for (let t = 0; t < TONES.length; t++) {
      const mag = goertzel(slice, sampleRate, TONES[t]);
      totalMag += mag;
      if (mag > bestMag) {
        bestMag = mag;
        bestTone = t;
      }
    }
    const norm = totalMag > 0 ? bestMag / totalMag : 0;
    perSymbol.push(norm);
    decoded.push(bestTone);
  }

  // Reassemble bits from 3-bit symbols (pad the tail).
  const bits: number[] = [];
  for (const sym of decoded) {
    bits.push((sym >> 2) & 1, (sym >> 1) & 1, sym & 1);
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    bytes.push(v);
  }
  if (bytes.length < expectedBytes) {
    return { frame: null, crcOk: false, confidence: 0, perSymbol };
  }
  const frame = new Uint8Array(bytes.slice(0, expectedBytes));
  const payload = frame.slice(0, expectedBytes - 1);
  const crcOk = frame[expectedBytes - 1] === crc8(payload);
  const confidence = perSymbol.reduce((a, b) => a + b, 0) / Math.max(perSymbol.length, 1);
  return { frame, crcOk, confidence, perSymbol };
}

export function goertzel(samples: Float32Array, sampleRate: number, freq: number): number {
  const k = (2 * Math.PI * freq) / sampleRate;
  const coeff = 2 * Math.cos(k);
  let s1 = 0;
  let s2 = 0;
  for (const x of samples) {
    const s0 = x + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(Math.max(s1 * s1 + s2 * s2 - coeff * s1 * s2, 0));
}

/** Time-of-flight: given round-trip samples (ms) and sound speed, return bound. */
export function distanceFromTof(rttMs: number, speedOfSound = 343): number {
  // Signal must travel out and back: distance = c * t / 2.
  return (speedOfSound * rttMs) / 2000;
}

/* ---------- Ambient fingerprint ---------- */

export interface AmbientSketch {
  spectrumSketch: string; // hex of 16 quantized band energies
  captureMs: number;
  entropyBits: number;
}

/**
 * Build a compact acoustic spatiotemporal sketch: 16 log-spaced bands
 * (300 Hz – 21 kHz) quantized to 4 bits each. Captures room acoustics,
 * HVAC, crowd noise — a moment that cannot be replayed on demand.
 */
export function ambientSketch(samples: Float32Array, sampleRate: number, captureMs: number): AmbientSketch {
  const bandEdges = Array.from({ length: 17 }, (_, i) => 300 * Math.pow(21000 / 300, i / 16));
  const bands: number[] = [];
  for (let i = 0; i < 16; i++) {
    const lo = bandEdges[i];
    const hi = bandEdges[i + 1];
    const center = (lo + hi) / 2;
    const windowSize = Math.min(samples.length, Math.floor(sampleRate * 0.05));
    const step = Math.max(1, Math.floor(samples.length / 40));
    let peak = 0;
    for (let off = 0; off + windowSize <= samples.length; off += step) {
      const slice = samples.subarray(off, off + windowSize);
      const mag = goertzel(slice, sampleRate, center);
      if (mag > peak) peak = mag;
    }
    bands.push(peak);
  }
  const max = Math.max(...bands, 1e-9);
  const nibbles = bands.map((b) => Math.min(15, Math.round(15 * Math.sqrt(b / max))));
  const sketchBytes = new Uint8Array(8);
  for (let i = 0; i < 8; i++) sketchBytes[i] = (nibbles[2 * i] << 4) | nibbles[2 * i + 1];
  // Rough usable-entropy estimate: 4 bits per non-saturated band.
  const active = nibbles.filter((n) => n > 1).length;
  return {
    spectrumSketch: Array.from(sketchBytes, (b) => b.toString(16).padStart(2, '0')).join(''),
    captureMs,
    entropyBits: Math.min(64, active * 4),
  };
}

export { SAMPLE_RATE };
