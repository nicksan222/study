/** @file Validates captured input and starts an authored transform. */

import type * as t from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { pageTransformContextSchema } from '@study/contracts';
import type { Transaction } from '@study/server';
import { Effect, Option } from 'effect';

import type { Notes } from '#server/features/notes/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { emitRequested } from './transform-requested.ts';

export function requestTransform(
  tx: Transaction,
  context: typeof pageTransformContextSchema.Type,
  value: typeof t.transformRequestSchema.Type
) {
  if (context.requestId !== value.contextRequestId)
    throw new StudyError('invalid_input', 'Captured context mismatch');

  if (
    value.editTargetVersionId !== undefined &&
    !context.inputs.some(
      (input) =>
        input.input.kind === 'page' &&
        input.input.versionId === value.editTargetVersionId &&
        input.scope.kind === 'document'
    )
  )
    throw new StudyError('invalid_input', 'Proposals require a captured whole authored version');

  const result = tx
    .store(PageTransformsStore)
    .requestTransform({ ...value, noteId: context.noteId, instruction: context.instruction });

  if (result.created) emitRequested(tx, result.request);

  return result.request;
}

export function selectRequestTransform(
  notes: Option.Option<Pick<(typeof Notes)['Service'], 'requestPageTransform'>>
) {
  return (
    Option.getOrUndefined(notes)?.requestPageTransform ??
    (() => Effect.fail(new StudyError('unsupported', 'Note service is unavailable')))
  );
}
