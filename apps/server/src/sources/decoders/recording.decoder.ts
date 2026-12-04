/** @file Validates imported WAV metadata, PCM format, payload length, and duration before recording ingestion. */

import { StudyError } from '@study/contracts';

export function validateRecordingImport(input: {
  readonly requestId: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly durationMs: number;
}) {
  const b = new Wave(input.bytes);

  if (!validMetadata(input) || b.length < 46 || b.length > 44 + 16000 * 60 * 60 * 2)
    throw new StudyError('invalid_input', 'invalid recording import');

  if (!validWaveHeader(b) || !validPcmFormat(b) || !validPayload(b, input.durationMs))
    throw new StudyError('invalid_input', 'invalid recording import');
}

class Wave {
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length(): number {
    return this.bytes.byteLength;
  }

  ascii(start: number, end: number): string {
    return String.fromCharCode(...this.bytes.subarray(start, end));
  }

  readUInt16LE(offset: number): number {
    return this.view.getUint16(offset, true);
  }

  readUInt32LE(offset: number): number {
    return this.view.getUint32(offset, true);
  }
}

function validMetadata(input: { requestId: string; name: string; durationMs: number }) {
  return (
    input.requestId.trim().length > 0 &&
    input.requestId.length <= 256 &&
    input.name.trim().length > 0 &&
    input.name.length <= 1024 &&
    Number.isSafeInteger(input.durationMs) &&
    input.durationMs >= 0 &&
    input.durationMs <= 3600000
  );
}

function validWaveHeader(b: Wave) {
  return (
    b.ascii(0, 4) === 'RIFF' &&
    b.readUInt32LE(4) === b.length - 8 &&
    b.ascii(8, 16) === 'WAVEfmt ' &&
    b.readUInt32LE(16) === 16
  );
}

function validPcmFormat(b: Wave) {
  return (
    b.readUInt16LE(20) === 1 &&
    b.readUInt16LE(22) === 1 &&
    b.readUInt32LE(24) === 16000 &&
    b.readUInt32LE(28) === 32000 &&
    b.readUInt16LE(32) === 2 &&
    b.readUInt16LE(34) === 16
  );
}

function validPayload(b: Wave, durationMs: number) {
  return (
    b.ascii(36, 40) === 'data' &&
    b.readUInt32LE(40) === b.length - 44 &&
    (b.length - 44) % 2 === 0 &&
    Math.round((b.length - 44) / 32) === durationMs
  );
}
