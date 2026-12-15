/** @file Reads imported WAV recordings: metadata, PCM format, payload length and duration. */

import { z } from 'zod';

import * as featureErrors from '../errors.ts';

const present = (limit: number) =>
  z
    .string()
    .max(limit)
    .refine((value) => value.trim().length > 0);

const metadataSchema = z.object({
  requestId: present(256),
  name: present(1024),
  durationMs: z.int().min(0).max(3_600_000)
});

const headerBytes = 44;

const bytesPerMs = 32;

const maxBytes = headerBytes + 16_000 * 60 * 60 * 2;

/**
 * A mono 16 kHz 16-bit PCM WAV file with the canonical 44-byte header, the only audio the
 * recorder writes.
 */
export class WaveRecording {
  private readonly view: DataView;

  private constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** Accepts an imported recording only if its metadata and audio agree with what the recorder writes. */
  static import(input: {
    readonly requestId: string;
    readonly name: string;
    readonly bytes: Uint8Array;
    readonly durationMs: number;
  }): WaveRecording {
    const wave = new WaveRecording(input.bytes);

    if (
      !metadataSchema.safeParse(input).success ||
      !wave.wellFormed() ||
      wave.durationMs !== input.durationMs
    )
      throw featureErrors.invalidInput('invalid recording import');

    return wave;
  }

  get durationMs(): number {
    return Math.round(this.payloadLength / bytesPerMs);
  }

  private get payloadLength(): number {
    return this.bytes.byteLength - headerBytes;
  }

  private wellFormed(): boolean {
    const length = this.bytes.byteLength;

    return (
      length >= headerBytes + 2 &&
      length <= maxBytes &&
      this.riffHeader() &&
      this.pcmFormat() &&
      this.payload()
    );
  }

  private riffHeader(): boolean {
    return (
      this.ascii(0, 4) === 'RIFF' &&
      this.uint32(4) === this.bytes.byteLength - 8 &&
      this.ascii(8, 16) === 'WAVEfmt ' &&
      this.uint32(16) === 16
    );
  }

  private pcmFormat(): boolean {
    return (
      this.uint16(20) === 1 &&
      this.uint16(22) === 1 &&
      this.uint32(24) === 16_000 &&
      this.uint32(28) === 32_000 &&
      this.uint16(32) === 2 &&
      this.uint16(34) === 16
    );
  }

  private payload(): boolean {
    return (
      this.ascii(36, 40) === 'data' &&
      this.uint32(40) === this.payloadLength &&
      this.payloadLength % 2 === 0
    );
  }

  private ascii(start: number, end: number): string {
    return String.fromCharCode(...this.bytes.subarray(start, end));
  }

  private uint16(offset: number): number {
    return this.view.getUint16(offset, true);
  }

  private uint32(offset: number): number {
    return this.view.getUint32(offset, true);
  }
}
