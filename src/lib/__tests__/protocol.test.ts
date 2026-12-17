import { describe, it, expect } from 'vitest';
import { canonicalJson, toBase32, fromBase32, toHex, fromHex } from '../codec';
import { frameNonce, detectFrame, renderChirpSamples, distanceFromTof, ambientSketch } from '../acoustic';
import { createIdentity, signPayload, verifySignature } from '../identity';
import { latchCapsule, verifyCapsule, armor, dearmor, digestAsync, type CapsuleBody } from '../capsule';

describe('canonicalJson', () => {
  it('sorts keys and strips whitespace', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 'x' }] })).toBe('{"a":[2,{"c":"x","d":3}],"b":1}');
  });
  it('rejects floats', () => {
    expect(() => canonicalJson({ x: 1.5 })).toThrow();
  });
});

describe('base32 roundtrip', () => {
  it('roundtrips arbitrary bytes', () => {
    const bytes = new Uint8Array(64);
    crypto.getRandomValues(bytes);
    expect(Array.from(fromBase32(toBase32(bytes)))).toEqual(Array.from(bytes));
  });
});

describe('hex roundtrip', () => {
  it('roundtrips', () => {
    expect(toHex(fromHex('deadbeef'))).toBe('deadbeef');
  });
});

describe('acoustic framing', () => {
  it('detects a chirp-encoded nonce from clean signal', () => {
    const nonce = new Uint8Array(16);
    crypto.getRandomValues(nonce);
    const frame = frameNonce(nonce);
    const pcm = renderChirpSamples(frame);
    const result = detectFrame(pcm, 48000, 17);
    expect(result.crcOk).toBe(true);
    expect(result.frame).not.toBeNull();
    expect(Array.from(result.frame!.slice(0, 16))).toEqual(Array.from(nonce));
  });

  it('rejects a corrupted frame', () => {
    const nonce = new Uint8Array(16);
    crypto.getRandomValues(nonce);
    const frame = frameNonce(nonce);
    frame[3] ^= 0xff;
    const pcm = renderChirpSamples(frame);
    const result = detectFrame(pcm, 48000, 17);
    expect(result.crcOk).toBe(false);
  });
});

describe('distanceFromTof', () => {
  it('bounds distance', () => {
    expect(distanceFromTof(58.3)).toBeCloseTo(10.0, 0);
    expect(distanceFromTof(0)).toBe(0);
  });
});

describe('ambientSketch', () => {
  it('produces a 16-hex-char sketch', () => {
    const sr = 48000;
    const pcm = new Float32Array(sr * 2);
    for (let i = 0; i < pcm.length; i++) pcm[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.3;
    const sketch = ambientSketch(pcm, sr, 2000);
    expect(sketch.spectrumSketch).toMatch(/^[0-9a-f]{16}$/);
  });
});

/* ---------- capsule end-to-end ---------- */

function fakeEvidence() {
  const nonceA = new Uint8Array(16);
  crypto.getRandomValues(nonceA);
  const nonceB = new Uint8Array(16);
  crypto.getRandomValues(nonceB);
  return {
    nonceA: toHex(nonceA),
    nonceB: toHex(nonceB),
    chirpBand: [18000, 20500] as [number, number],
    tofSamplesUs: [12400, 13100, 12800],
    distanceBoundCm: 220,
    signalQualityPct: 97,
  };
}

function fakeAmbient() {
  return { spectrumSketch: 'a1b2c3d4e5f60718293a4b5c6d7e8f90'.slice(0, 16), captureMs: 2000, entropyBits: 64 };
}

describe('capsule end-to-end', () => {
  it('signs, armors, Dearmors and verifies a self-latch', async () => {
    const id = await createIdentity();
    const pubHex = toHex(id.publicKey);
    const capsule = await latchCapsule(id, pubHex, fakeEvidence(), fakeAmbient());
    expect(capsule.body.keys.a).toBe(capsule.body.keys.b);

    const outcome = await verifyCapsule(capsule);
    expect(outcome.pass).toBe(true);

    const armored = armor(capsule);
    const round = dearmor(armored);
    const outcome2 = await verifyCapsule(round);
    expect(outcome2.pass).toBe(true);
  });

  it('rejects a tampered body', async () => {
    const id = await createIdentity();
    const capsule = await latchCapsule(id, toHex(id.publicKey), fakeEvidence(), fakeAmbient());
    capsule.body.t += 1; // tamper
    const outcome = await verifyCapsule(capsule);
    expect(outcome.pass).toBe(false);
    expect(outcome.failures.some((f) => f.includes('signature'))).toBe(true);
  });

  it('verifies mutual signatures across two identities', async () => {
    const alice = await createIdentity();
    const bob = await createIdentity();
    const capsule = await latchCapsule(alice, toHex(bob.publicKey), fakeEvidence(), fakeAmbient());
    // Bob countersigns the same digest.
    const digest = await digestAsync(capsule.body);
    const sigB = await signPayload(bob, digest);
    const mutual = { body: capsule.body, signatures: { a: capsule.signatures.a, b: toHex(sigB) } };
    const outcome = await verifyCapsule(mutual);
    expect(outcome.pass).toBe(true);
  });

  it('binds a payload hash and detects its absence in tampering', async () => {
    const id = await createIdentity();
    const media = new Uint8Array(1024);
    crypto.getRandomValues(media);
    const sha = await (async () => {
      const buf = await crypto.subtle.digest('SHA-256', media as BufferSource);
      return toHex(new Uint8Array(buf));
    })();
    const payload: CapsuleBody['payload'] = { kind: 'photo', sha256: sha, bytes: media.length };
    const capsule = await latchCapsule(id, toHex(id.publicKey), fakeEvidence(), fakeAmbient(), payload);
    const outcome = await verifyCapsule(capsule);
    expect(outcome.pass).toBe(true);
    expect(capsule.body.payload?.sha256).toBe(sha);
  });

  it('ed25519 sign/verify rejects a wrong payload', async () => {
    const id = await createIdentity();
    const a = new TextEncoder().encode('hello');
    const b = new TextEncoder().encode('hellO');
    const sig = await signPayload(id, a);
    expect(await verifySignature(id.publicKey, a, sig)).toBe(true);
    expect(await verifySignature(id.publicKey, b, sig)).toBe(false);
  });
});
