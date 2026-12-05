/** @file Generates authored Page alternatives from exact captured note evidence. */

import { StepFailedError, Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import {
  errorKindSchema,
  isRetryable,
  selectionReferenceKey,
  StudyError,
  transformPublicationSchema
} from '@study/contracts';
import type {
  ErrorKind,
  PageCitation,
  PageTransformContext,
  PageVersionId,
  TransformPublication,
  TransformSnapshot
} from '@study/contracts';

import { AgentRunner } from '../../core/ai/agent-runner.service.ts';
import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import type { AgentRunOwner } from '../../core/workflows/agent-progress.service.ts';
import { PageTransformAgent } from '../agents/page-transform.agent.ts';
import { EvidenceCatalog } from '../decoders/evidence-catalog.decoder.ts';
import { canonicalPageTransformOutput } from '../decoders/page-transform-output.decoder.ts';
import { pageTransformPrompt } from '../decoders/page-transform-prompt.decoder.ts';
import { validatePageTransform } from '../decoders/page-transform.decoder.ts';
import { decodeStored, encodeStored } from '../decoders/transform-request.decoder.ts';
import { PAGE_TRANSFORM_WORKFLOW, PagesService, transformInactive } from '../pages.service.ts';

type GenerationRequested = OutboxEventOf<'PageGenerationRequested'>;

type CitationReference = Pick<PageCitation, 'input' | 'target' | 'anchor'>;

/** A journaled step outcome: a domain failure is recorded once instead of being retried. */
type StepOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly kind: ErrorKind; readonly message: string };

async function outcome<T>(work: () => T | Promise<T>): Promise<StepOutcome<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (!(error instanceof StudyError) || isRetryable(error.kind)) throw error;

    return { ok: false, kind: errorKindSchema.parse(error.kind), message: error.message };
  }
}

function exhausted(error: unknown): StepOutcome<never> {
  if (!(error instanceof StepFailedError)) throw error;

  return { ok: false, kind: 'transient', message: error.cause.message };
}

/**
 * Writes the requested Page from the captured notes, merged Pages or study notes, and publishes
 * it while the request is still active. A failure is recorded on the request before the run
 * fails.
 */
@StartsOn('PageGenerationRequested', {
  subscription: 'pages/transform',
  emits: ['PagePublished', 'PageGenerationFailed']
})
@Workflow(PAGE_TRANSFORM_WORKFLOW)
export class TransformWorkflow {
  constructor(
    private readonly pages: PagesService,
    private readonly agents: AgentRunner
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const event = eventOf(input) as GenerationRequested;
    const request = this.pages.transform({ requestId: event.requestId });

    if (
      event.causationId !== null ||
      event.correlationId !== request.id ||
      event.inputVersion !== 1 ||
      event.depth !== 0
    )
      throw new StudyError('invalid_input', 'Page generation event identity mismatch');

    if (request.resultVersionId !== null) return;

    // Journaled results are JSON, so the publication travels with its bigints as strings.
    const generated = await ctx
      .step('generate-authored-document', ({ signal }) =>
        outcome(async () => encodeStored(await this.generate(request, event, signal)))
      )
      .catch(exhausted);
    const published = generated.ok
      ? await ctx
          .step('publish-authored-document', ({ attempt }) =>
            outcome(async () =>
              String(
                await this.publish(
                  request,
                  decodeStored(transformPublicationSchema, generated.value),
                  { instanceId: ctx.workflowId, step: 'publish-authored-document', attempt }
                )
              )
            )
          )
          .catch(exhausted)
      : generated;

    if (published.ok) return;

    await ctx.step('record-authored-generation-failure', () => {
      this.pages.failTransform({
        requestId: request.id,
        eventId: event.eventId,
        errorKind: published.kind
      });
    });

    throw new StudyError(published.kind, published.message);
  }

  private publish(
    request: TransformSnapshot,
    publication: TransformPublication,
    owner: AgentRunOwner
  ): PageVersionId | Promise<PageVersionId> {
    if (request.studyNotes) return this.pages.notes().publishStudyNotes(publication, owner);

    return request.merge
      ? this.pages.publishMerge(publication, owner)
      : this.pages.notes().publishPageTransform(publication, owner);
  }

  private context(
    request: TransformSnapshot,
    eventId: string
  ): PageTransformContext | Promise<PageTransformContext> {
    const current = this.pages.transform({ requestId: request.id });

    if (transformInactive(current, eventId))
      throw new StudyError('cancelled', 'Page generation is no longer active');

    if (request.studyNotes) return this.pages.notes().studyNotesContext({ requestId: request.id });

    return request.merge
      ? this.pages.mergeContext({ requestId: request.id })
      : this.pages.notes().pageTransformContext({ requestId: request.id });
  }

  private async generate(
    request: TransformSnapshot,
    event: GenerationRequested,
    signal: AbortSignal
  ): Promise<TransformPublication> {
    const context = await this.context(request, event.eventId);
    const catalog = new EvidenceCatalog<CitationReference>();

    for (const input of context.inputs)
      for (const [index, excerpt] of input.excerpts.entries())
        catalog.add({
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
      catalog.add({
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
    const output = await this.agents.run(
      PageTransformAgent,
      { prompt },
      { signal, maxRetries: 0, searchSources: (query) => catalog.search(query) }
    );

    if (transformInactive(this.pages.transform({ requestId: request.id }), event.eventId))
      throw new StudyError('cancelled', 'Page generation is no longer active');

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
        generationEventId: event.eventId,
        language: context.preferences.language,
        citations
      };

      validatePageTransform(context, publication, request.editTargetVersionId);

      return publication;
    } catch (cause) {
      if (cause instanceof StudyError) throw cause;

      throw new StudyError('invalid_input', 'Invalid Page output', { cause });
    }
  }
}
