/**
 * capsule.ts — Reality Capsule (.clatch): build, sign, verify, armor.
 *
 * A capsule binds:
 *   - both Ed25519 public keys (mutual commitment)
 *   - acoustic session evidence (ultrasonic nonce exchange + ToF bound)
 *   - ambient environmental fingerprint (acoustic spectrum sketch)
 *   - optional payload commitment (SHA-256 of user media)
 *
 * Signed digest is canonical JSON over the capsule body; signature is
 * detached and stored alongside. File stays well under 4 KB.
 */

import { canonicalJson, toHex, fromHex, toBase32, fromBase32 } from './codec';
import { signPayload, verifySignature } from './identity';
import type { Identity } from './identity';

export const CAPSULE_VERSION = 1;

export interface AcousticEvidence {
  nonceA: string;
  nonceB: string;
  chirpBand: [number, number];
  /** Round-trip times in whole microseconds — canonical JSON forbids floats. */
  tofSamplesUs: number[];
  /** Meters, two decimal places, quantized to integer hundredths of a meter. */
  distanceBoundCm: number;
  /** Detector confidence, 0..100 integer percent. */
  signalQualityPct: number;
}

export interface AmbientFingerprint {
  spectrumSketch: string; // base32 of 16 quantized band energies
  captureMs: number;
  entropyBits: number;
}

export interface CapsuleBody {
  v: number;
  keys: { a: string; b: string }; // hex ed25519 public keys
  keyIds: { a: string; b: string };
  t: number; // latch time (ms epoch)
  acoustic: AcousticEvidence;
  ambient: AmbientFingerprint;
  payload?: { kind: 'note' | 'photo' | 'scan'; sha256: string; bytes: number };
  nonce: string; // fresh 128-bit latch nonce
}

export interface SignedCapsule {
  body: CapsuleBody;
  signatures: { a: string; b: string }; // hex, over canonical(body)
}

export interface VerifyOutcome {
  pass: boolean;
  failures: string[];
  checks: Array<{ name: string; ok: boolean; detail: string }>;
  body?: CapsuleBody;
}

let digestCache = new Map<string, Uint8Array>();
export async function digestAsync(body: CapsuleBody): Promise<Uint8Array> {
  const key = canonicalJson(body);
  const cached = digestCache.get(key);
  if (cached) return cached;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key) as BufferSource);
  const out = new Uint8Array(buf);
  if (digestCache.size > 64) digestCache = new Map();
  digestCache.set(key, out);
  return out;
}

export async function latchCapsule(
  identity: Identity,
  peerPubHex: string,
  acoustic: AcousticEvidence,
  ambient: AmbientFingerprint,
  payload?: CapsuleBody['payload'],
): Promise<SignedCapsule> {
  const nonce = new Uint8Array(16);
  crypto.getRandomValues(nonce);
  const body: CapsuleBody = {
    v: CAPSULE_VERSION,
    keys: { a: toHex(identity.publicKey), b: peerPubHex.toLowerCase() },
    keyIds: { a: '', b: '' }, // filled below from the public keys themselves
    t: Date.now(),
    acoustic,
    ambient,
    nonce: toHex(nonce),
  };
  if (payload) body.payload = payload;

  // keyIds are derived from keys; fill both before signing.
  const peerPub = fromHex(peerPubHex);
  body.keyIds.a = (await sha256Hex(identity.publicKey)).slice(0, 16);
  body.keyIds.b = (await sha256Hex(peerPub)).slice(0, 16);

  const digest = await digestAsync(body);
  const sig = await signPayload(identity, digest);
  return {
    body,
    signatures: {
      a: toHex(sig),
      b: '', // filled by the peer after mutual exchange
    },
  };
}

export async function countersign(
  peerPubHex: string,
  capsule: SignedCapsule,
  identity: Identity,
): Promise<SignedCapsule> {
  const digest = await digestAsync(capsule.body);
  const sig = await signPayload(identity, digest);
  return {
    body: capsule.body,
    signatures: { a: capsule.signatures.a, b: toHex(sig) },
  };
}

export async function verifyCapsule(capsule: SignedCapsule): Promise<VerifyOutcome> {
  const checks: VerifyOutcome['checks'] = [];
  const failures: string[] = [];
  const body = capsule.body;

  try {
    const digest = await digestAsync(body);
    const pubA = fromHex(body.keys.a);
    const pubB = fromHex(body.keys.b);
    const sigA = fromHex(capsule.signatures.a);
    const sigB = fromHex(capsule.signatures.b);

    // keyIds must be the correct truncation of the bound public keys.
    const idA = (await sha256Hex(pubA)).slice(0, 16);
    const idB = (await sha256Hex(pubB)).slice(0, 16);
    const idOk = body.keyIds.a === idA && body.keyIds.b === idB;
    checks.push({ name: 'key id binding', ok: idOk, detail: idOk ? 'keyIds match keys' : 'keyIds do not match keys' });
    if (!idOk) failures.push('keyIds do not match public keys');

    const okA = await verifySignature(pubA, digest, sigA);
    checks.push({ name: 'signature A', ok: okA, detail: okA ? 'valid ed25519' : 'INVALID' });
    if (!okA) failures.push('signature A failed');

    const selfLatch = body.keys.a === body.keys.b;
    if (selfLatch) {
      // Single-party capsule: binds one key to the moment. Sig B not expected.
      const okB = capsule.signatures.b === '';
      checks.push({ name: 'mode', ok: true, detail: 'self-latch (single party)' });
      checks.push({ name: 'signature B', ok: true, detail: 'not applicable' });
      if (!okB) failures.push('unexpected signature B on self-latch capsule');
    } else {
      const okB = await verifySignature(pubB, digest, sigB);
      checks.push({ name: 'mode', ok: true, detail: 'mutual latch (two parties)' });
      checks.push({ name: 'signature B', ok: okB, detail: okB ? 'valid ed25519' : 'INVALID' });
      if (!okB) failures.push('signature B failed');
    }

    const distOk = body.acoustic.distanceBoundCm > 0 && body.acoustic.distanceBoundCm <= 1000;
    checks.push({ name: 'distance bound', ok: distOk, detail: `<= ${(body.acoustic.distanceBoundCm / 100).toFixed(2)} m` });
    if (!distOk) failures.push('distance bound out of protocol range');

    const tofOk = body.acoustic.tofSamplesUs.length >= 1 && body.acoustic.tofSamplesUs.every((s) => s > 0);
    checks.push({ name: 'time-of-flight samples', ok: tofOk, detail: `${body.acoustic.tofSamplesUs.length} sample(s)` });
    if (!tofOk) failures.push('no valid ToF samples');

    if (body.ambient.entropyBits < 32) {
      failures.push('ambient fingerprint entropy too low');
      checks.push({ name: 'ambient entropy', ok: false, detail: `${body.ambient.entropyBits} bits` });
    } else {
      checks.push({ name: 'ambient entropy', ok: true, detail: `${body.ambient.entropyBits} bits` });
    }

    return { pass: failures.length === 0, failures, checks, body };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'unknown error';
    return { pass: false, failures: ['malformed capsule: ' + msg], checks, body: undefined };
  }
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return toHex(new Uint8Array(buf));
}

/* ---------- ASCII armor ---------- */

export function armor(capsule: SignedCapsule): string {
  const json = canonicalJson(capsule);
  const b32 = toBase32(new TextEncoder().encode(json));
  const lines: string[] = ['-----BEGIN CHRONO-LATCH CAPSULE-----'];
  for (let i = 0; i < b32.length; i += 64) lines.push(b32.slice(i, i + 64));
  lines.push('-----END CHRONO-LATCH CAPSULE-----');
  return lines.join('\n');
}

export function dearmor(text: string): SignedCapsule {
  const stripped = text
    .split('\n')
    .filter((l) => !l.startsWith('-----'))
    .join('');
  const jsonBytes = fromBase32(stripped);
  const json = new TextDecoder().decode(jsonBytes);
  const parsed = JSON.parse(json) as SignedCapsule;
  if (!parsed.body || !parsed.signatures) throw new Error('not a capsule');
  return parsed;
}

export function keyIdFromHex(pubHex: string): Promise<string> {
  return sha256Hex(fromHex(pubHex)).then((h) => h.slice(0, 16));
}

export function capsuleFileName(capsule: SignedCapsule): string {
  const d = new Date(capsule.body.t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `clatch-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-${capsule.body.nonce.slice(0, 6)}.clatch`;
}
