/** @file Reconstructs merge context from immutable authored versions. */

import type * as t from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { PagesStore, PageVersionsStore } from '#server/features/pages/store/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { wholeDocumentExcerpts } from './whole-document-excerpts.ts';

/** Exact immutable versions are the durable capture; no synthetic note is created. */
export function mergeContextInTransaction(
  tx: Transaction,
  v: typeof t.transformKeySchema.Type
): typeof t.pageTransformContextSchema.Type {
  const request = tx.store(PageTransformsStore).transform(v);

  if (!request.merge) throw new StudyError('invalid_input', 'Not a page merge');

  const inputs = request.merge.versions.map((id) => {
    const version = tx.store(PageVersionsStore).version({ id });
    const doc = tx.store(PagesStore).page({ id: version.pageId });

    if (version.status !== 'published')
      throw new StudyError('invalid_input', 'Merge requires published pages');

    const excerpts = wholeDocumentExcerpts(version.document);

    if (!excerpts.length) throw new StudyError('invalid_input', 'Merge input has no text');

    return {
      input: { kind: 'page' as const, versionId: id },
      scope: { kind: 'document' as const },
      snapshotId: version.snapshotId,
      pageId: version.pageId,
      name: doc.title,
      document: version.document,
      excerpts
    };
  });

  if (new Set(inputs.map((input) => input.pageId)).size !== inputs.length)
    throw new StudyError('invalid_input', 'Select distinct pages');

  if (
    inputs.reduce(
      (size, input) =>
        size +
        JSON.stringify(input.document, (_, value: unknown) =>
          typeof value === 'bigint' ? String(value) : value
        ).length,
      0
    ) > 200000
  )
    throw new StudyError('invalid_input', 'Selected pages exceed merge limits');

  return {
    requestId: request.contextRequestId,
    noteId: null,
    intentKey: request.merge.key,
    instruction: request.instruction,
    preferences: { language: request.merge.language },
    selectionRevision: 0n,
    inputs,
    messages: [],
    excludedMessages: 0
  };
}

export function mergeContext(v: typeof t.transformKeySchema.Type) {
  return transaction((tx) => mergeContextInTransaction(tx, v));
}
