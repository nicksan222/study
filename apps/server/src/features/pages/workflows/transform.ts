/** @file Generates authored Page alternatives from exact captured note evidence. */

import { failureSchema, StudyError } from '@study/contracts';
import { pageGenerationRequestedSchema } from '@study/contracts';
import { pageVersionIdSchema } from '@study/contracts';
import { selectionReferenceKey } from '@study/contracts';
import type { pageCitationSchema as citationSchema } from '@study/contracts';
import { transformPublicationSchema } from '@study/contracts';
import type { transformSnapshotSchema } from '@study/contracts';
import {
  agentGeneration,
  createEvidenceCatalog,
  defineWorkflow,
  defineWorkflowHandler,
  isFailure
} from '@study/server';
import type { AsyncContext } from '@study/server';
import { Schema } from 'effect';

import { Notes } from '#server/features/notes/index';
import { pageTransformAgent } from '#server/features/pages/agents/page-transform';
import { validatePageTransform } from '#server/features/pages/decoders/page-transform';
import { canonicalPageTransformOutput } from '#server/features/pages/decoders/page-transform-output';
import { pageTransformPrompt } from '#server/features/pages/decoders/page-transform-prompt';
import { Pages } from '#server/features/pages/index';
import { transformInactive } from '#server/features/pages/service/transforms';

export const pageTransformWorkflow = defineWorkflow({
  name: 'document-transform',
  version: 1,
  payload: Schema.Struct({ event: pageGenerationRequestedSchema }),
  success: pageVersionIdSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

const transformDependencies = {
  pages: Pages,
  notes: Notes,
  pageAgent: agentGeneration(pageTransformAgent)
};

type TransformDependencies = AsyncContext<typeof transformDependencies>;

export const pageTransformRegistration = defineWorkflowHandler(pageTransformWorkflow, {
  uses: transformDependencies,
  execute: async ({ pages, step, publish }, { event }) => {
    const request = await pages.transform({ requestId: event.requestId });

    if (
      event.causationId !== null ||
      event.correlationId !== request.id ||
      event.inputVersion !== 1 ||
      event.depth !== 0
    )
      throw new StudyError('invalid_input', 'Page generation event identity mismatch');

    if (request.resultVersionId !== null) return request.resultVersionId;

    try {
      const output = await step(
        {
          name: 'generate-authored-document',
          success: transformPublicationSchema,
          retry: 'resumable'
        },
        (inner) => generateTransform(inner, request, event)
      );

      return await publish(
        { name: 'publish-authored-document', success: pageVersionIdSchema },
        ({ pages, notes }) =>
          request.studyNotes
            ? notes.publishStudyNotes(output)
            : request.merge
              ? pages.publishMerge(output)
              : notes.publishPageTransform(output)
      );
    } catch (error) {
      if (!isFailure(error)) throw error;

      await publish({ name: 'record-authored-generation-failure' }, ({ pages }) =>
        pages.failTransform({
          requestId: request.id,
          eventId: event.eventId,
          errorKind: error.kind
        })
      );

      throw error;
    }
  },
  triggers: [
    {
      subscription: 'document-transform',
      event: 'PageGenerationRequested',
      emits: ['PagePublished', 'PageGenerationFailed']
    }
  ]
});

export const { handler: pageTransformHandler } = pageTransformRegistration;

async function generateTransform(
  { pages, notes, pageAgent }: TransformDependencies,
  request: typeof transformSnapshotSchema.Type,
  { requestId, eventId }: typeof pageGenerationRequestedSchema.Type
) {
  const preflight = async () => {
    const current = await pages.transform({ requestId });

    if (transformInactive(current, eventId))
      throw new StudyError('cancelled', 'Page generation is no longer active');

    if (request.studyNotes) return notes.studyNotesContext({ requestId: request.id });

    return request.merge
      ? pages.mergeContext({ requestId: request.id })
      : notes.pageTransformContext({ requestId: request.id });
  };
  const context = await preflight();
  const catalog = createEvidenceCatalog<{
    input: typeof citationSchema.Type.input;
    target: typeof citationSchema.Type.target;
    anchor: typeof citationSchema.Type.anchor;
  }>([]);

  for (const input of context.inputs)
    for (const [index, excerpt] of input.excerpts.entries())
      catalog.addDocument({
        key: `${selectionReferenceKey(input.input)}:${index}`,
        name: input.name,
        reference: {
          input: input.input,
          target: { blockId: excerpt.blockId, start: excerpt.start, end: excerpt.end },
          anchor: excerpt.anchor
        },
        quoteLimit: 100000,
        blocks: [{ text: excerpt.text, blockOrdinal: excerpt.blockOrdinal }]
      });

  for (const message of context.messages)
    catalog.addDocument({
      key: `message:${message.versionId}`,
      name: `${message.role} ${message.messageId}`,
      reference: {
        input: { kind: 'message', versionId: message.versionId },
        target: null,
        anchor: { type: 'authored' }
      },
      quoteLimit: 100000,
      blocks: [{ text: message.text, blockOrdinal: 0 }]
    });

  const { prompt, editTarget } = pageTransformPrompt(request, context);
  const output = await pageAgent.generate(
    { prompt },
    { maxRetries: 0, preflight, searchSources: (query) => catalog.search(query) }
  );

  try {
    const result = canonicalPageTransformOutput(output, editTarget?.document?.blocks);
    const citations = catalog
      .citations(
        [
          ...result.document.blocks.map((block) => block.text),
          ...result.report.notes.map((note) => note.explanation)
        ].join('\n')
      )
      .map(({ marker, reference, quote }) => ({ marker, ...reference, quote }));
    const publication = {
      ...result,
      requestId: request.id,
      generationEventId: eventId,
      language: context.preferences.language,
      citations
    };

    validatePageTransform(context, publication, request.editTargetVersionId);

    return publication;
  } catch (cause) {
    throw cause instanceof StudyError
      ? cause
      : new StudyError('invalid_input', 'Invalid Page output', { cause });
  }
}
