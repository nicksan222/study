import { describe, expect, test } from 'vite-plus/test';

import { validateRecordingImport } from './recording.decoder.ts';

function wav() {
  const bytes = new Uint8Array(44 + 32);
  const encode = new TextEncoder();
  const view = new DataView(bytes.buffer);

  bytes.set(encode.encode('RIFF'), 0);
  bytes.set(encode.encode('WAVEfmt '), 8);
  bytes.set(encode.encode('data'), 36);
  view.setUint32(4, bytes.length - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, 32, true);

  return bytes;
}

const metadata = { requestId: 'recording-1', name: 'voice.wav', durationMs: 1 };

const invalid = expect.objectContaining({ kind: 'invalid_input' });

describe('validateRecordingImport', () => {
  test('accepts mono 16 kHz PCM in a bounded view of a larger buffer', () => {
    const padded = new Uint8Array(80);

    padded.set(wav(), 2);

    expect(() =>
      validateRecordingImport({ ...metadata, bytes: padded.subarray(2, 78) })
    ).not.toThrow();
  });

  test.each([{ requestId: ' ' }, { name: '' }, { durationMs: 1.5 }, { durationMs: 2 }])(
    'rejects invalid metadata %j',
    (update) => {
      expect(() => validateRecordingImport({ ...metadata, ...update, bytes: wav() })).toThrow(
        invalid
      );
    }
  );

  test.each([0, 4, 8, 16, 20, 22, 24, 28, 32, 34, 36, 40])(
    'rejects inconsistent WAV data at offset %s',
    (offset) => {
      const bytes = wav();

      bytes[offset] ^= 0xff;

      expect(() => validateRecordingImport({ ...metadata, bytes })).toThrow(invalid);
    }
  );

  test('classifies a truncated header as invalid input', () => {
    expect(() => validateRecordingImport({ ...metadata, bytes: wav().subarray(0, 31) })).toThrow(
      invalid
    );
  });
});
