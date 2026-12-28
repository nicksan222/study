/** JSON for the code: IDs become decimal strings, as inputs expect, and files only their size. */
export function toStudyJson(value: unknown): string {
  return JSON.stringify(value, plainValue) ?? 'null';
}

function plainValue(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();

  return value instanceof Uint8Array ? `[file of ${value.length} bytes]` : value;
}
