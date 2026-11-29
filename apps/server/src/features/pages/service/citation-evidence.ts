/** @file Resolves exact claims and retained evidence for citation judgments. */

import type * as c from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { ExactPageInput } from '@study/contracts';
import type { Transaction } from '@study/server';

import { validRange } from '#server/features/pages/decoders/range';
import { PageVersionsStore } from '#server/features/pages/store/index';
import { extractionInTransaction } from '#server/features/sources/index';

export function evidenceBody(tx: Transaction, input: ExactPageInput) {
  if (input.kind === 'page') {
    const version = tx.store(PageVersionsStore).version({ id: input.versionId });

    if (version.status === 'published') return version.document;
  }

  if (input.kind === 'source' && input.snapshotId !== null)
    return extractionInTransaction(tx, { ...input, snapshotId: input.snapshotId }).document;

  throw new StudyError('invalid_input', 'Citation assessment requires retained canonical evidence');
}

export function claimVersion(tx: Transaction, target: typeof c.annotationTargetSchema.Type) {
  const v = tx.store(PageVersionsStore).version({ id: target.range.versionId });

  if (
    v.status !== 'published' ||
    v.pageId !== target.pageId ||
    v.snapshotId !== target.range.snapshotId ||
    !validRange(v.document, target.range)
  )
    throw new StudyError('invalid_input', 'Assessment claim requires an exact authored passage');

  return v;
}
