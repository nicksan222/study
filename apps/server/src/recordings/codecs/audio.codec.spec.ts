import { expect, test } from 'vite-plus/test';

import { encodePcm, encodeRecordingWav } from './audio.codec.ts';

test('encodes signed sample boundaries as little-endian PCM16', () => {
  expect(Array.from(encodePcm([-32768, -1, 0, 1, 32767]))).toEqual([
    0, 128, 255, 255, 0, 0, 1, 0, 255, 127
  ]);
});

test('sets the WAV sizes and mono format and appends chunks in order', () => {
  const wav = encodeRecordingWav([encodePcm([-2, 0]), encodePcm([5])]);
  const header = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const decode = new TextDecoder();

  expect(decode.decode(wav.subarray(0, 4))).toBe('RIFF');
  expect(decode.decode(wav.subarray(8, 16))).toBe('WAVEfmt ');
  expect(decode.decode(wav.subarray(36, 40))).toBe('data');
  expect(header.getUint32(4, true)).toBe(wav.byteLength - 8);
  expect(header.getUint16(20, true)).toBe(1);
  expect(header.getUint16(22, true)).toBe(1);
  expect(header.getUint32(24, true)).toBe(16000);
  expect(header.getUint32(28, true)).toBe(32000);
  expect(header.getUint16(32, true)).toBe(2);
  expect(header.getUint16(34, true)).toBe(16);
  expect(header.getUint32(40, true)).toBe(6);
  expect(Array.from(wav.subarray(44))).toEqual([254, 255, 0, 0, 5, 0]);
});

test.each([
  ['no chunks', []],
  ['an empty chunk', [new Uint8Array()]],
  ['an incomplete sample', [Uint8Array.of(1)]]
])('rejects a WAV with %s', (_description, chunks) => {
  expect(() => encodeRecordingWav(chunks)).toThrow(
    expect.objectContaining({ kind: 'invalid_input' })
  );
});
