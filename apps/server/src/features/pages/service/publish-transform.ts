/** @file Publishes an active transform or its proposal atomically. */

import * as t from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { exactInputSchema, pageTransformContextSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { intentHash } from '#server/features/pages/decoders/intent';
import { validatePageTransform } from '#server/features/pages/decoders/page-transform';
import {
  PagesStore,
  PageProposalsStore,
  PageVersionsStore
} from '#server/features/pages/store/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

type Context = typeof pageTransformContextSchema.Type;

function publicationContent(
  request: typeof t.transformSnapshotSchema.Type,
  context: Context,
  value: typeof t.transformPublicationSchema.Type
) {
  const inputs: (typeof exactInputSchema.Type)[] = [
    ...context.inputs.map((input) => input.input),
    ...context.messages.map((message) => ({
      kind: 'message' as const,
      versionId: message.versionId
    }))
  ];

  return {
    requestId: request.id,
    document: value.document,
    inputs,
    citations: value.citations,
    operation: request.operations.includes('translate')
      ? ('translate' as const)
      : request.operations.includes('summarize')
        ? ('summarize' as const)
        : ('generate' as const),
    instruction: request.instruction || request.operations.join(', '),
    language: value.language ?? null
  };
}

export function publishTransform(
  tx: Transaction,
  context: Context | undefined,
  value: typeof t.transformPublicationSchema.Type
) {
  const store = tx.store(PageTransformsStore);
  const request = store.transform(value);

  if (request.cancelled || request.eventId !== value.generationEventId)
    throw new StudyError('cancelled', 'Page generation is no longer active');

  if (request.resultVersionId !== null) {
    store.finishTransform({ ...value, versionId: request.resultVersionId });

    return request.resultVersionId;
  }

  if (
    !context ||
    context.requestId !== request.contextRequestId ||
    context.instruction !== request.instruction
  )
    throw new StudyError('not_found', 'Captured page inputs are unavailable');

  validateMergeInputs(tx, request);

  validatePageTransform(context, value, request.editTargetVersionId);
  const common = publicationContent(request, context, value);
  let versionId;

  if (request.editTargetVersionId !== undefined) {
    const base = tx.store(PageVersionsStore).version({ id: request.editTargetVersionId });
    const result = tx.store(PageProposalsStore).proposeGenerated({
      ...common,
      pageId: base.pageId,
      expectedVersionId: base.id,
      key: `transform:${intentHash(t.transformKeySchema, value)}`
    });

    versionId = result.proposedVersionId;
  } else {
    const result = tx.store(PagesStore).createGenerated({
      ...common,
      title: request.title,
      noteId: context.noteId ?? undefined,
      projectId: standaloneProject(request)
    });

    versionId = result.version.id;
  }

  archiveMergeInputs(tx, request);

  store.finishTransform({ ...value, versionId });
  tx.emit({
    type: 'PagePublished',
    eventId: `published/${request.id}`,
    causationId: value.generationEventId,
    correlationId: request.id,
    inputVersion: 1,
    depth: 1,
    versionId
  });

  return versionId;
}

function standaloneProject(request: typeof t.transformSnapshotSchema.Type) {
  return request.studyNotes?.projectId ?? request.merge?.projectId;
}

function validateMergeInputs(tx: Transaction, request: typeof t.transformSnapshotSchema.Type) {
  if (request.merge) {
    for (const id of request.merge.versions) {
      const version = tx.store(PageVersionsStore).version({ id });
      const page = tx.store(PagesStore).page({ id: version.pageId });

      if (page.headVersionId !== id || page.archivedAt !== null)
        throw new StudyError('invalid_input', 'A selected page changed during the merge');
    }
  }
}

function archiveMergeInputs(tx: Transaction, request: typeof t.transformSnapshotSchema.Type) {
  if (request.merge)
    for (const id of request.merge.versions) {
      const version = tx.store(PageVersionsStore).version({ id });

      tx.store(PagesStore).archive({ id: version.pageId, archived: true });
    }
}
