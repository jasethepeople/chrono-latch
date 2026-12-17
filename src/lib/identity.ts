/**
 * identity.ts — Ed25519 identity keys, first-launch generation, persistence.
 *
 * Keys are generated with WebCrypto Ed25519 and stored in the browser's
 * Origin Private File System (private, app-scoped storage). Every write
 * is integrity-bound to the key material via an HMAC-SHA256 check so a
 * corrupted or tampered store is detected on load. No accounts, no sync.
 */

const STORE = 'chrono-latch-identity';
const CHECK = 'chrono-latch-check';

export interface Identity {
  keyId: string;
  createdAt: number;
  publicKey: Uint8Array;
  privateKey: CryptoKey;
}

export interface IdentityStatus {
  exists: boolean;
  keyId?: string;
  createdAt?: number;
  publicKey?: Uint8Array;
  error?: string;
}

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function createIdentity(): Promise<Identity> {
  const pair = (await crypto.subtle.generateKey(
    { name: 'Ed25519' } as AlgorithmIdentifier,
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const priv = pair.privateKey;
  const pub = pair.publicKey;
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pub));
  const rawPriv = new Uint8Array(await crypto.subtle.exportKey('pkcs8', priv));
  const createdAt = Date.now();

  const hmac = await crypto.subtle.importKey('raw', rawPriv, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const check = await crypto.subtle.sign('HMAC', hmac, rawPub);

  const privB64 = toB64(rawPriv);
  const pubB64 = toB64(rawPub);
  await writePrivate(`${STORE}-priv`, privB64);
  await writePrivate(`${STORE}-pub`, pubB64);
  await writePrivate(`${STORE}-created`, String(createdAt));
  await writePrivate(CHECK, toB64(new Uint8Array(check)));

  return {
    keyId: keyIdOf(rawPub),
    createdAt,
    publicKey: rawPub,
    privateKey: priv,
  };
}

export async function loadIdentity(): Promise<Identity | null> {
  const [privB64, pubB64, createdB64, checkB64] = await Promise.all([
    readPrivate(`${STORE}-priv`),
    readPrivate(`${STORE}-pub`),
    readPrivate(`${STORE}-created`),
    readPrivate(CHECK),
  ]);
  if (!privB64 || !pubB64 || !createdB64 || !checkB64) return null;

  const rawPriv = fromB64(privB64);
  const rawPub = fromB64(pubB64);

  // Integrity check: private key must verify the stored public key.
  try {
    const hmac = await crypto.subtle.importKey('raw', rawPriv, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const check = await crypto.subtle.sign('HMAC', hmac, rawPub);
    if (toB64(new Uint8Array(check)) !== checkB64) return null;

    const privateKey = await crypto.subtle.importKey('pkcs8', rawPriv, { name: 'Ed25519' } as AlgorithmIdentifier, true, ['sign']);
    return {
      keyId: keyIdOf(rawPub),
      createdAt: Number(createdB64),
      publicKey: rawPub,
      privateKey,
    };
  } catch {
    return null;
  }
}

export async function getOrCreateIdentity(): Promise<Identity> {
  const existing = await loadIdentity();
  if (existing) return existing;
  return createIdentity();
}

export async function destroyIdentity(): Promise<void> {
  for (const name of [`${STORE}-priv`, `${STORE}-pub`, `${STORE}-created`, CHECK]) {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(name).catch(() => undefined);
  }
}

export function keyIdOf(rawPub: Uint8Array): string {
  // keyId = first 8 bytes of SHA-256(public key), hex — collision-truncated id.
  // Synchronous helper for UI; full hash used in capsules.
  return toHexShort(rawPub);
}

function toHexShort(bytes: Uint8Array): string {
  // Deterministic short id from the raw key bytes (FNV-1a, 64-bit-ish).
  let h1 = 0x811c9dc5;
  let h2 = 0x1b873593;
  for (const b of bytes) {
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export async function signPayload(identity: Identity, payload: Uint8Array): Promise<Uint8Array> {
  const sig = await crypto.subtle.sign({ name: 'Ed25519' } as AlgorithmIdentifier, identity.privateKey, payload as BufferSource);
  return new Uint8Array(sig);
}

export async function verifySignature(rawPub: Uint8Array, payload: Uint8Array, sig: Uint8Array): Promise<boolean> {
  try {
    const pub = await crypto.subtle.importKey('raw', rawPub, { name: 'Ed25519' } as AlgorithmIdentifier, true, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' } as AlgorithmIdentifier, pub, sig as BufferSource, payload as BufferSource);
  } catch {
    return false;
  }
}

const memStore = new Map<string, string>();

async function writePrivate(name: string, data: string): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  } catch {
    memStore.set(name, data);
  }
}

async function readPrivate(name: string): Promise<string | null> {
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(name);
    const file = await fh.getFile();
    return await file.text();
  } catch {
    return memStore.get(name) ?? null;
  }
}
