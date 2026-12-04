/** @file Fingerprints logical impact rows without losing bigint identity. */

/** Hashes a JSON value with bigints written as decimal strings. */
export function impactToken(value: unknown): string {
  return new Bun.CryptoHasher('sha256')
    .update(JSON.stringify(value, (_, item: unknown) => (typeof item === 'bigint' ? String(item) : item)))
    .digest('hex');
}
