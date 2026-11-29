/** @file Creates a generation request for standalone study notes. */

import type * as t from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { Transaction } from '@study/server';
import { Effect, Option } from 'effect';

import type { Notes } from '#server/features/notes/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { emitRequested } from './transform-requested.ts';

export function requestStudyNotes(
  tx: Transaction,
  settings: typeof t.studyNotesRequestSchema.Type
) {
  const result = tx.store(PageTransformsStore).requestTransform({
    contextRequestId: `study-notes/${settings.key}`,
    noteId: null,
    title: settings.title,
    instruction: settings.instruction,
    operations: ['summarize', 'structure'],
    studyNotes: settings
  });

  if (result.created) emitRequested(tx, result.request);

  return result;
}

export function selectGenerateStudyNotes(
  notes: Option.Option<Pick<(typeof Notes)['Service'], 'generateStudyNotes'>>
) {
  return (
    Option.getOrUndefined(notes)?.generateStudyNotes ??
    (() => Effect.fail(new StudyError('unsupported', 'Note service is unavailable')))
  );
}
