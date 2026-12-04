import { StudyError } from '@study/contracts';

/** Recordings are 16 kHz mono PCM16 and last at most one hour. */
export const MAX_RECORDING_SAMPLES = 16_000 * 60 * 60;

/** Little-endian PCM16 bytes for validated samples. */
export function encodePcm(samples: readonly number[]): Uint8Array {
  const pcm = new DataView(new ArrayBuffer(samples.length * 2));

  samples.forEach((sample, index) => pcm.setInt16(index * 2, sample, true));

  return new Uint8Array(pcm.buffer);
}

/** A mono 16 kHz, 16-bit WAV file of stored PCM chunks, in order. */
export function encodeRecordingWav(chunks: readonly Uint8Array[]): Uint8Array {
  let size = 0;

  for (const chunk of chunks) {
    if (chunk.byteLength === 0 || chunk.byteLength % 2 !== 0)
      throw new StudyError('invalid_input', 'Recording PCM is invalid');

    size += chunk.byteLength;

    if (size > MAX_RECORDING_SAMPLES * 2)
      throw new StudyError('invalid_input', 'Recording is too large');
  }

  if (size === 0) throw new StudyError('invalid_input', 'Recording is empty');

  const wav = new Uint8Array(44 + size);
  const header = new DataView(wav.buffer);
  const ascii = (offset: number, text: string) => wav.set(new TextEncoder().encode(text), offset);

  ascii(0, 'RIFF');
  header.setUint32(4, wav.length - 8, true);
  ascii(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, 16_000, true);
  header.setUint32(28, 32_000, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  ascii(36, 'data');
  header.setUint32(40, size, true);

  let offset = 44;

  for (const chunk of chunks) {
    wav.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return wav;
}
