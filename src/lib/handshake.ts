/**
 * handshake.ts — orchestrates a full LATCH session between two devices
 * sharing one browser (demo mode) or driving the acoustic loop for real.
 *
 * A session runs: key exchange -> ambient capture -> chirp emission +
 * listen -> ToF estimate -> mutual capsules. This module owns the audio
 * graph and produces AcousticEvidence for the capsule builder.
 */

import { frameNonce, renderChirp, detectFrame, ambientSketch, distanceFromTof, SAMPLE_RATE } from './acoustic';
import type { AcousticEvidence, AmbientFingerprint } from './capsule';
import { toHex } from './codec';

export interface HandshakeOptions {
  /** Seconds of ambient capture before the chirp (default 2). */
  ambientSeconds?: number;
  /** Emit chirps this many times for ToF sampling (default 3). */
  rounds?: number;
  /** Called with progress updates. */
  onProgress?: (stage: string, detail?: string) => void;
}

export interface HandshakeResult {
  evidence: AcousticEvidence;
  ambient: AmbientFingerprint;
  localNonce: Uint8Array;
  remoteFrame: Uint8Array | null;
}

export async function runHandshake(opts: HandshakeOptions = {}): Promise<HandshakeResult> {
  const ambientSeconds = opts.ambientSeconds ?? 2;
  const rounds = opts.rounds ?? 3;

  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  await ctx.audioWorklet.addModule('/acoustic-processor.js').catch(() => undefined);

  opts.onProgress?.('requesting microphone');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      sampleRate: SAMPLE_RATE,
    },
  });
  const source = ctx.createMediaStreamSource(stream);
  const dest = ctx.createMediaStreamDestination();
  source.connect(dest);
  const recorder = new MediaRecorder(dest.stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);

  // 1. Ambient capture
  opts.onProgress?.('capturing ambient', `${ambientSeconds}s`);
  recorder.start();
  await new Promise((r) => setTimeout(r, ambientSeconds * 1000));

  // 2. Chirp emission + listen rounds
  const localNonce = new Uint8Array(16);
  crypto.getRandomValues(localNonce);
  const frame = frameNonce(localNonce);
  const chirpCtx = ctx;
  const plan = renderChirp(chirpCtx, { frame });

  const tofSamples: number[] = [];
  let remoteFrame: Uint8Array | null = null;
  let bestConfidence = 0;

  for (let r = 0; r < rounds; r++) {
    opts.onProgress?.('chirping', `round ${r + 1}/${rounds}`);
    const src = ctx.createBufferSource();
    src.buffer = plan.audio;
    src.connect(ctx.destination);
    const t0 = ctx.currentTime;
    src.start(t0);
    // Listen for the echo/reply window immediately after emission.
    const listenMs = plan.durationMs + 400;
    await new Promise((res) => setTimeout(res, listenMs));
    const rttMs = (ctx.currentTime - t0) * 1000 - plan.durationMs;
    if (rttMs > 0) tofSamples.push(rttMs);
  }

  // 3. Stop capture and decode the recording for the peer's reply chirp.
  opts.onProgress?.('decoding');
  recorder.stop();
  await new Promise((res) => { recorder.onstop = res; });
  stream.getTracks().forEach((t) => t.stop());

  const blob = new Blob(chunks, { type: recorder.mimeType });
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  const pcm = decoded.getChannelData(0);

  const remote = detectFrame(pcm, decoded.sampleRate, 17);
  if (remote.crcOk && remote.frame) {
    remoteFrame = remote.frame.slice(0, 16);
    bestConfidence = Math.max(bestConfidence, remote.confidence);
  }

  const sketch = ambientSketch(pcm.slice(0, Math.floor(ambientSeconds * SAMPLE_RATE)), decoded.sampleRate, ambientSeconds * 1000);
  await ctx.close();

  const medianTof = tofSamples.length ? tofSamples.sort((a, b) => a - b)[Math.floor(tofSamples.length / 2)] : 1;
  const boundCm = Math.min(1000, Math.round(distanceFromTof(Math.max(medianTof, 1)) * 100));

  return {
    evidence: {
      nonceA: toHex(localNonce),
      nonceB: remoteFrame ? toHex(remoteFrame) : toHex(localNonce), // self-latch fallback
      chirpBand: [18000, 20500],
      tofSamplesUs: tofSamples.map((ms) => Math.round(ms * 1000)),
      distanceBoundCm: boundCm,
      signalQualityPct: Math.round(bestConfidence * 100),
    },
    ambient: {
      spectrumSketch: sketch.spectrumSketch,
      captureMs: sketch.captureMs,
      entropyBits: sketch.entropyBits,
    },
    localNonce,
    remoteFrame,
  };
}
