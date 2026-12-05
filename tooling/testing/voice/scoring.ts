/** Converts normalized float samples to the signed 16-bit integers dictation accepts. */
export function pcm16(pcm: Float32Array) {
  return Array.from(pcm, (sample) => Math.max(-32768, Math.min(32767, Math.round(sample * 32768))));
}

/** Compares transcripts by words, ignoring case, punctuation and Unicode composition. */
export function normalize(text: string) {
  return (
    text
      .toLocaleLowerCase('en')
      .normalize('NFC')
      .replaceAll('’', "'")
      .replace(/[^\p{L}\p{N}'\s]/gu, '')
      .match(/\S+/g) ?? []
  );
}
