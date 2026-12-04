/** @file Provides shared input-size, cancellation, and anchored-document helpers used by source decoders. */

import { StudyError } from '@study/contracts';
import type { Block, Document, ErrorKind } from '@study/contracts';

export const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;

export function checkInput(bytes: Uint8Array, limit: number, signal?: AbortSignal): void {
  checkAbort(signal);

  if (!Number.isSafeInteger(limit) || limit <= 0 || bytes.byteLength > limit)
    throw new StudyError('invalid_input', 'Source exceeds the reader size limit');
}

export function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted)
    throw new StudyError('cancelled', 'Reading was cancelled', {
      cause: signal.reason
    });
}

type Meta = Document['meta'];

export function document(
  blocks: Block[],
  extractor: string,
  {
    pageCount = null,
    provider = null,
    omissions = []
  }: Partial<Pick<Meta, 'pageCount' | 'provider' | 'omissions'>> = {}
): Document {
  return {
    blocks,
    meta: {
      extractor,
      extractorVersion: 1,
      provider,
      durationMs: null,
      pageCount,
      refiners: [],
      waitingFor: [],
      corrected: false,
      omissions
    }
  };
}

/** Keeps a `StudyError` as it is and classifies anything else as `kind`. */
export function orStudyError(kind: ErrorKind, message: string) {
  return (cause: unknown): StudyError =>
    cause instanceof StudyError ? cause : new StudyError(kind, message, { cause });
}
