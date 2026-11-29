/** @file Retries exact generation and emits a new request event. */

import { StudyError } from '@study/contracts';
import type { Transaction } from '@study/server';
import { Effect, Option } from 'effect';

import type { Notes } from '#server/features/notes/index';
import type { Pages } from '#server/features/pages/service/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { emitRequested } from './transform-requested.ts';

export function retryTransform(tx: Transaction, value: { requestId: string; retryId: string }) {
  const store = tx.store(PageTransformsStore);
  const old = store.transform(value);

  if (old.cancelled) throw new StudyError('cancelled', 'Page generation is cancelled');

  if (old.resultVersionId !== null || old.eventId === value.retryId) return old;

  const request = store.changeTransform({
    ...value,
    eventId: value.retryId,
    cancel: false,
    errorKind: null
  });

  emitRequested(tx, request);

  return request;
}

export function selectRetryTransform(
  pages: Pick<(typeof Pages)['Service'], 'transform' | 'retryMerge'>,
  notes: Option.Option<Pick<(typeof Notes)['Service'], 'retryPageTransform'>>
) {
  return Effect.fnUntraced(function* (input: { requestId: string; retryId: string }) {
    const request = yield* pages.transform(input);

    if (request.merge || request.studyNotes) return yield* pages.retryMerge(input);

    return yield* Option.isSome(notes)
      ? notes.value.retryPageTransform(input)
      : Effect.fail(new StudyError('unsupported', 'Note service is unavailable'));
  });
}
