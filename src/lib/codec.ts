/**
 * codec.ts — canonical serialization for Reality Capsules.
 *
 * Capsules must verify identically on any machine, so every hashed or
 * signed structure is serialized through a canonical JSON encoder:
 * keys sorted lexicographically, no whitespace, UTF-8, integers only.
 */

export function canonicalJson(value: unknown): string {
  return canonicalize(value);
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw new Error('non-integer numbers are not canonical');
    }
    return String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + canonicalize(v)).join(',') + '}';
  }
  throw new Error('cannot canonicalize value of type ' + typeof value);
}

/** Hex / base58-free encoding helpers. Base32 (RFC 4648, lowercase, no pad). */

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';

export function toBase32(bytes: Uint8Array): string {
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

export function fromBase32(s: string): Uint8Array {
  const clean = s.toLowerCase().replace(/[^a-z2-7]/g, '');
  let bits = 0;
  let acc = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v === -1) throw new Error('invalid base32 character');
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((acc >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(s: string): Uint8Array {
  if (s.length % 2 !== 0) throw new Error('hex string has odd length');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) {
    const v = parseInt(s.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(v)) throw new Error('invalid hex byte');
    out[i] = v;
  }
  return out;
}

/** FNV-1a based string hash — used only for visual fingerprint words. */
export function shortFingerprint(bytes: Uint8Array): string {
  const words = ['atlas', 'basil', 'cobra', 'delta', 'ember', 'fjord', 'granite', 'helix', 'ion', 'jade',
    'kiln', 'lumen', 'mesa', 'north', 'onyx', 'pixel', 'quartz', 'ridge', 'slate', 'tundra',
    'umber', 'vertex', 'willow', 'xenon', 'yarrow', 'zephyr', 'anchor', 'brass', 'chalk', 'drift'];
  const h1 = hash32(bytes, 0x811c9dc5);
  const h2 = hash32(bytes, 0x1b873593);
  return `${words[h1 % words.length]}-${words[(h1 >>> 8) % words.length]}-${words[h2 % words.length]}`;
}

function hash32(bytes: Uint8Array, seed: number): number {
  let h = seed;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
