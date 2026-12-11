/** Bounded presentation text of a value, for progress and traces; the value itself is unchanged. */
export function traceDetail(value: unknown): { text: string; truncated: boolean } {
  let text: string;

  try {
    text =
      typeof value === 'string'
        ? value
        : (JSON.stringify(
            value,
            (_, item: unknown) => (typeof item === 'bigint' ? String(item) : item),
            2
          ) ?? '');
  } catch {
    text = '[Unserializable value]';
  }

  return { text: text.slice(0, 12000), truncated: text.length > 12000 };
}
