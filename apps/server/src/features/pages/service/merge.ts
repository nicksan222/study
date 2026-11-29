/** @file Validates exact authored versions and captures a durable merge. */

import * as t from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';
import { Option, Schema } from 'effect';

import { PagesStore } from '#server/features/pages/store/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { mergeContextInTransaction } from './merge-context.ts';

function requestMerge(tx: Transaction, input: typeof t.mergeRequestSchema.Type) {
  const value = Schema.decodeUnknownSync(t.mergeRequestSchema)(input);
  const store = tx.store(PageTransformsStore);
  const contextRequestId = `merge/${value.key}`;
  const old = store.findTransform({ requestId: `document/${contextRequestId}` });
  const result = store.requestTransform({
    contextRequestId,
    title: value.title,
    operations: ['combine', 'deduplicate', 'structure'],
    noteId: null,
    instruction: value.instruction,
    merge: value
  });

  if (Option.isSome(old)) return result.request;

  const context = mergeContextInTransaction(tx, { requestId: result.request.id });

  for (const input of context.inputs) {
    const page = tx.store(PagesStore).page({ id: input.pageId! });

    if (
      page.headVersionId !== (input.input.kind === 'page' ? input.input.versionId : null) ||
      page.archivedAt !== null
    )
      throw new StudyError('invalid_input', 'Select current, active page versions');
  }

  tx.emit({
    type: 'PageGenerationRequested',
    eventId: result.request.eventId,
    causationId: null,
    correlationId: result.request.id,
    inputVersion: 1,
    depth: 0,
    requestId: result.request.id
  });

  return result.request;
}

export function merge(v: typeof t.mergeRequestSchema.Type) {
  return transaction((tx) => requestMerge(tx, v));
}
