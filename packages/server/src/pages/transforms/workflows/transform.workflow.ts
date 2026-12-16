/** @file Generates authored Page alternatives from exact captured note evidence. */

import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { selectionReferenceKey } from '@study/server/api';

import { AgentRunner, createEvidenceCatalog } from '#core/ai';
import { eventOf, StartsOn } from '#core/outbox/outbox.decorators';
import type { OutboxEventOf, OutboxInput } from '#core/outbox/outbox.decorators';
import type { AgentRunOwner } from '#core/workflows/agent-progress.service';
import { parseStored, stringify } from '#core/workflows/schema-json.service';
import { exhausted, outcome } from '#core/workflows/workflow-engine.module';

import { StudyError } from '../../../api/errors.ts';
import type { PageVersionId } from '../../../api/ids.ts';
import { pageTransformPrompt } from '../../decoders/page-transform-prompt.decoder.ts';
import { transformPublicationSchema } from '../../dto/publish-transform.dto.ts';
import type { TransformPublication } from '../../dto/publish-transform.dto.ts';
import type {
  PageTransformContext,
  TransformSnapshot
} from '../../entities/page-transform.entity.ts';
import type { PageCitation } from '../../entities/page.entity.ts';
import * as featureErrors from '../../errors.ts';
import { PAGE_TRANSFORM_WORKFLOW, PagesService, transformInactive } from '../../pages.service.ts';
import { PageTransformAgent } from '../agents/page-transform.agent.ts';
import { canonicalPageTransformOutput } from '../decoders/page-transform-output.decoder.ts';
import { PageTransformCheck } from '../decoders/page-transform.decoder.ts';

type GenerationRequested = OutboxEventOf<'PageGenerationRequested'>;

type CitationReference = Pick<PageCitation, 'input' | 'target' | 'anchor'>;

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
export class TransformWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly pages: PagesService,
    private readonly agents: AgentRunner
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const event = eventOf(input) as GenerationRequested;
    const request = await this.pages.transform({ requestId: event.requestId });

    if (
      event.causationId !== null ||
      event.correlationId !== request.id ||
      event.inputVersion !== 1 ||
      event.depth !== 0
    )
      throw featureErrors.invalidInput('Page generation event identity mismatch');

    if (request.resultVersionId !== null) return;

    // Journaled results are JSON, so the publication travels with its bigints as strings.
    const generated = await ctx
      .step('generate-authored-document', ({ signal }) =>
        outcome(async () => stringify(await this.generate(request, event, signal)))
      )
      .catch(exhausted);
    const published = generated.ok
      ? await ctx
          .step('publish-authored-document', ({ attempt }) =>
            outcome(async () =>
              String(
                await this.publish(
                  request,
                  parseStored(transformPublicationSchema, generated.value),
                  { instanceId: ctx.workflowId, step: 'publish-authored-document', attempt }
                )
              )
            )
          )
          .catch(exhausted)
      : generated;

    if (published.ok) return;

    await ctx.step('record-authored-generation-failure', async () => {
      await this.pages.failTransform({
        requestId: request.id,
        eventId: event.eventId,
        errorKind: published.kind
      });
    });

    throw featureErrors.fromFailure(published.kind, published.message);
  }

  private async publish(
    request: TransformSnapshot,
    publication: TransformPublication,
    owner: AgentRunOwner
  ): Promise<PageVersionId> {
    if (request.studyNotes) return this.pages.notes().publishStudyNotes(publication, owner);

    return request.merge
      ? this.pages.publishMerge(publication, owner)
      : this.pages.notes().publishPageTransform(publication, owner);
  }

  private async context(
    request: TransformSnapshot,
    eventId: string
  ): Promise<PageTransformContext> {
    const current = await this.pages.transform({ requestId: request.id });

    if (transformInactive(current, eventId))
      throw featureErrors.cancelled('Page generation request is inactive');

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
    const catalog = createEvidenceCatalog<CitationReference>([]);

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
    const output = await this.agents.run(
      PageTransformAgent,
      { prompt },
      { signal, maxRetries: 0, searchSources: (query) => catalog.search(query) }
    );

    if (transformInactive(await this.pages.transform({ requestId: request.id }), event.eventId))
      throw featureErrors.cancelled('Page generation request is inactive');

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

      new PageTransformCheck(context).accept(publication, request.editTargetVersionId);

      return publication;
    } catch (cause) {
      if (cause instanceof StudyError) throw cause;

      throw featureErrors.invalidInput('Invalid Page output', { cause });
    }
  }
}
