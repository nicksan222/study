/** @file Provides shared input-size, cancellation, and anchored-document helpers used by source decoders. */

import { StudyError } from '../../api/errors.ts';
import type { ErrorKind } from '../../api/errors.ts';
import type { Block, Document } from '../entities/document.entity.ts';
import * as featureErrors from '../errors.ts';

export const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;

/** A bounded, cancellable read of source bytes: the abort signal a decoder honours and the size it accepts. */
export class SourceRead {
  constructor(private readonly signal?: AbortSignal) {}

  /** Accepts `bytes` no larger than `limit` while the read is still live. */
  accept(bytes: Uint8Array, limit: number): void {
    this.proceed();

    if (!Number.isSafeInteger(limit) || limit <= 0 || bytes.byteLength > limit)
      throw featureErrors.invalidInput('Source exceeds the reader size limit');
  }

  /** Stops the read once its signal is aborted, keeping the abort reason as the cause. */
  proceed(): void {
    if (this.signal?.aborted)
      throw featureErrors.cancelled('Reading was cancelled', {
        cause: this.signal.reason
      });
  }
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
    cause instanceof StudyError ? cause : featureErrors.fromFailure(kind, message, { cause });
}
