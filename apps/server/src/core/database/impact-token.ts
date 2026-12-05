/** A stable digest of a JSON value; bigints are written as decimal strings. */
export function impactToken(value: unknown): string {
  return new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify(value, (_key, item: unknown) =>
        typeof item === 'bigint' ? String(item) : item
      )
    )
    .digest('hex');
}
