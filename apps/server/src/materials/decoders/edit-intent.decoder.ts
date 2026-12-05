/** @file Canonicalizes schema-encoded idempotency intents for durable replay. */

export function canonicalJson(encoded: string): string {
  return JSON.stringify(JSON.parse(encoded), (_, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;

    return Object.fromEntries(
      Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
    );
  });
}
