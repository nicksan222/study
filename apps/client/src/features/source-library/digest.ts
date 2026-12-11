/** Lowercase hexadecimal text for a content digest, stable across renders. */
export function digestHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
