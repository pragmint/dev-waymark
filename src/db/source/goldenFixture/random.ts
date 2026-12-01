// Deterministic stand-ins for the ids, hashes and choices a real extract would carry. Everything
// is seeded by a string, so one record's values don't shift when another record changes.

function digest(algorithm: 'sha1' | 'sha256', seed: string): Uint8Array {
  const hasher = new Bun.CryptoHasher(algorithm);
  hasher.update(seed);
  return hasher.digest();
}

/** A 40-character git sha. */
export function sha(seed: string): string {
  return Buffer.from(digest('sha1', seed)).toString('hex');
}

const DLT_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A 14-character id in the style dlt gives each raw row (`_dlt_id`). */
export function dltId(seed: string): string {
  return [...digest('sha256', seed).slice(0, 14)]
    .map(byte => DLT_ALPHABET[byte % DLT_ALPHABET.length])
    .join('');
}

/** A GitHub GraphQL node id: a type prefix and a base64 payload. */
export function nodeId(prefix: string, seed: string): string {
  return `${prefix}_${Buffer.from(digest('sha1', seed).slice(0, 12)).toString('base64url')}`;
}

export type Rng = {
  /** A float in [0, 1). */
  next(): number;
  /** An integer in [min, max]. */
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
};

/** mulberry32, seeded from the string's hash. */
export function rng(seed: string): Rng {
  let state = new DataView(digest('sha1', seed).buffer).getUint32(0);
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)] as T;
  return { next, int, pick };
}
