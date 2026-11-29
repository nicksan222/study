/** Presents a bounded tool payload as `key: value` lines plus a one-line summary of its values. */
export function toolSummary(text: string) {
  const fields = objectFields(text);

  if (!fields) return { inline: text || undefined, lines: text || undefined };

  if (!fields.length) return { inline: undefined, lines: text };

  return {
    inline: fields.map(([, value]) => value).join(' · '),
    lines: fields.map(([key, value]) => `${key}: ${value}`).join('\n')
  };
}

function objectFields(text: string) {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }

  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;

  return Object.entries(value).map(
    ([key, field]) => [key, typeof field === 'string' ? field : JSON.stringify(field)] as const
  );
}
