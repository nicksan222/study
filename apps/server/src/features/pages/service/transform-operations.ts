/** @file Owns transform operations within this feature. */

import type * as t from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { atomic, publicationAtomic } from '@study/server';
import type { Waiting } from '@study/server';
import { Effect } from 'effect';

import { PageMergesStore } from '#server/features/pages/store/merges';
import { PageTransformsStore } from '#server/features/pages/store/transforms';
import { Workflows } from '#server/features/workflows/index';

import { mergeContext, requestMerge } from './merge.ts';
import { publishTransform, retryTransform, transformInactive } from './transforms.ts';

/** Correlated workflow cancellation, run with the cancelling operation's context. */
export const workflowCancellation = Effect.succeed({
  cancelCorrelatedExecutions: Workflows.cancelCorrelatedExecutions
});

export function pageTransformOperations(
  waiting: Waiting<{ workflows: typeof workflowCancellation }>
) {
  return {
    merges: atomic((tx, v: { projectId?: ProjectId; studyNotes?: boolean }) => {
      const merges = tx.store(PageMergesStore);
      const pending: (typeof t.transformSnapshotSchema.Type)[] = [];
      let page;

      do {
        page = merges.merges({ ...v, pending: true, offset: pending.length, limit: 1000 });
        pending.push(...page);
      } while (page.length === 1000);

      const completed = merges.merges({ ...v, pending: false, offset: 0, limit: 3 });

      return [...pending, ...completed];
    }),
    merge: atomic((tx, v: typeof t.mergeRequestSchema.Type) => requestMerge(tx, v)),
    mergeContext: atomic((tx, v: typeof t.transformKeySchema.Type) => mergeContext(tx, v)),
    publishMerge: publicationAtomic((tx, v: typeof t.transformPublicationSchema.Type) => {
      const request = tx.store(PageTransformsStore).transform(v);

      if (!request.merge) throw new StudyError('invalid_input', 'Not a page merge');

      return publishTransform(
        tx,
        request.resultVersionId === null ? mergeContext(tx, v) : undefined,
        v
      );
    }),
    retryMerge: atomic((tx, v: { requestId: string; retryId: string }) => {
      const request = tx.store(PageTransformsStore).transform(v);

      if (!request.merge && !request.studyNotes)
        throw new StudyError('invalid_input', 'Not a standalone generation');

      return retryTransform(tx, v);
    }),
    transform: atomic((tx, v: typeof t.transformKeySchema.Type) =>
      tx.store(PageTransformsStore).transform(v)
    ),
    cancelTransform: waiting(async ({ atomic, workflows }, v: typeof t.transformKeySchema.Type) => {
      const request = atomic((tx) =>
        tx.store(PageTransformsStore).changeTransform({ ...v, cancel: true, errorKind: null })
      );

      if (request.resultVersionId === null)
        await workflows.cancelCorrelatedExecutions(request.id, 'document-transform/v1');

      return request;
    }),
    failTransform: publicationAtomic(
      (
        tx,
        v: {
          requestId: string;
          eventId: string;
          errorKind: typeof t.transformSnapshotSchema.Type.errorKind;
        }
      ) => {
        const old = tx.store(PageTransformsStore).transform(v);

        if (transformInactive(old, v.eventId)) return;

        tx.store(PageTransformsStore).changeTransform({ ...v, cancel: false });
        tx.emit({
          type: 'PageGenerationFailed',
          eventId: `document-failed/${v.eventId}`,
          causationId: v.eventId,
          correlationId: v.requestId,
          inputVersion: 1,
          depth: 1,
          requestId: v.requestId,
          generationEventId: v.eventId,
          errorKind: v.errorKind ?? 'internal'
        });
      }
    )
  };
}
