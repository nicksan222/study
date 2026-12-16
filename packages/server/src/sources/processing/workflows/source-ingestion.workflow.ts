import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { sourceIngestionWorkflow } from '@study/server/api';

import { AgentRunner } from '#core/ai';
import { eventOf, StartsOn } from '#core/outbox/outbox.decorators';
import type { OutboxEventOf, OutboxInput } from '#core/outbox/outbox.decorators';
import { AgentProgressService } from '#core/workflows/agent-progress.service';
import type { AgentRunOwner } from '#core/workflows/agent-progress.service';
import { WorkflowConfigurationService } from '#core/workflows/workflow-configuration.service';
import { exhausted, outcome } from '#core/workflows/workflow-engine.module';
import type { StepOutcome } from '#core/workflows/workflow-engine.module';

import { SettingsService } from '../../../settings/settings.service.ts';
import { decoderPath, fetchedPageKind } from '../../decoders/capability.decoder.ts';
import { DEFAULT_MAX_BYTES, orStudyError, SourceRead } from '../../decoders/common.decoder.ts';
import { fetchLink } from '../../decoders/link.decoder.ts';
import { decodeText } from '../../decoders/text.decoder.ts';
import type { Document } from '../../entities/document.entity.ts';
import * as featureErrors from '../../errors.ts';
import { SourceConversionService } from '../../source-conversion.service.ts';
import type { ConversionContext } from '../../source-conversion.service.types.ts';
import { SourcesService } from '../../sources.service.ts';
import type { SourceKind } from '../../support/sniff.shared.ts';
import { SourcePublicationService } from '../source-publication.service.ts';

/** What the decoder reads: the retained bytes, or for a link the page fetched for it. */
interface DecodingInput {
  readonly bytes: Uint8Array;
  readonly kind: SourceKind;
  readonly mime: string;
  readonly uri: string | null;
}

/** A fetched link page as journaled, its bytes in base64. */
interface FetchedPage {
  readonly url: string;
  readonly name: string;
  readonly mime: string;
  readonly bytes: string;
}

/**
 * Decodes the retained capture of one processing request into the source's document. A link is
 * fetched once and its page journaled, so a restart decodes the same bytes.
 */
@StartsOn('SourceProcessingRequested', {
  subscription: 'sources/ingestion',
  emits: ['SourceIndexed', 'SourceProcessingFailed']
})
@Workflow(sourceIngestionWorkflow)
export class SourceIngestionWorkflow implements WorkflowRunner<OutboxInput, string> {
  constructor(
    private readonly conversion: SourceConversionService,
    private readonly sources: SourcesService,
    private readonly publication: SourcePublicationService,
    private readonly settings: SettingsService,
    private readonly agents: AgentRunner,
    private readonly progress: AgentProgressService,
    private readonly configuration: WorkflowConfigurationService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input) as OutboxEventOf<'SourceProcessingRequested'>;
    const fetched = await ctx
      .step('fetch-source', ({ signal }) =>
        outcome(async () => {
          await this.publication.assertCurrent(event);
          const snapshot = await this.sources.sourceSnapshot({
            id: event.sourceId,
            revision: event.inputVersion
          });

          if (snapshot.kind !== 'link') return null;

          if (snapshot.uri === null) throw featureErrors.invalidInput('Link has no URI');

          const page = await fetchLink(snapshot.uri, {
            maxBytes: DEFAULT_MAX_BYTES,
            signal
          });

          return { ...page, bytes: page.bytes.toBase64() };
        }, signal)
      )
      .catch(exhausted);
    const strategy = fetched.ok
      ? await ctx
          .step('resolve-conversion-strategy', () =>
            outcome(async () => {
              if ((await this.decodingInput(event, fetched.value)).kind !== 'pdf') return null;

              return this.conversion.conversionStrategyForInput(
                await this.settings.textConversionStrategy(),
                'pdf'
              ).id;
            })
          )
          .catch(exhausted)
      : fetched;
    const decoded = strategy.ok
      ? await this.decodeWhenConfigured(
          ctx,
          event,
          fetched.ok ? fetched.value : null,
          strategy.value
        )
      : strategy;

    return this.publication.settle(ctx, event, decoded);
  }

  /** Leaves a configuration failure parked while retaining completed fetch and decode attempts. */
  private async decodeWhenConfigured(
    ctx: WorkflowContext,
    event: OutboxEventOf<'SourceProcessingRequested'>,
    page: FetchedPage | null,
    strategy: string | null
  ): Promise<StepOutcome<string>> {
    return this.configuration.runWhenConfigured<string>(ctx, (run) => {
      const step = run === 1 ? 'decode-source' : `decode-source/${run}`;

      return ctx
        .step(step, async ({ signal, attempt }) => {
          const result = await outcome(async () => {
            await this.publication.assertCurrent(event);
            const owner = { instanceId: ctx.workflowId, step, attempt };
            const document = await this.decode(
              await this.decodingInput(event, page),
              strategy,
              signal,
              owner
            );

            return JSON.stringify(document);
          });

          signal.throwIfAborted();

          return result;
        })
        .catch(exhausted);
    });
  }

  /** The retained capture, or for a link the page fetched for it. */
  private async decodingInput(
    event: OutboxEventOf<'SourceProcessingRequested'>,
    page: FetchedPage | null
  ): Promise<DecodingInput> {
    if (!page)
      return this.sources.sourceSnapshot({ id: event.sourceId, revision: event.inputVersion });

    const bytes = Uint8Array.fromBase64(page.bytes);

    return { bytes, uri: page.url, ...fetchedPageKind(page.name, bytes, page.mime) };
  }

  /** Decodes locally, or transcribes a PDF or an image with the model. */
  private async decode(
    input: DecodingInput,
    strategy: string | null,
    signal: AbortSignal,
    owner: AgentRunOwner
  ): Promise<Document> {
    const path = decoderPath(input);

    if (path === 'vision') {
      const context: ConversionContext = {
        generate: (agent, data) =>
          this.agents.run(agent, data, {
            signal,
            maxRetries: 0,
            attempt: owner.attempt,
            recordInput: false,
            observe: async (observation) => this.progress.observe(owner, observation)
          })
      };

      if (input.kind !== 'pdf') return this.conversion.transcribeImage(input, context);

      if (strategy === null) throw featureErrors.invalidConfiguration();

      return this.conversion.convertDocument(
        strategy,
        { kind: 'pdf', bytes: input.bytes },
        context
      );
    }

    try {
      if (path === 'html') {
        new SourceRead().accept(input.bytes, DEFAULT_MAX_BYTES);

        const { decodeHtml } = await import('../../decoders/html.decoder.ts');

        return decodeHtml({ bytes: input.bytes, url: input.uri ?? undefined });
      }

      if (path === 'text') {
        new SourceRead().accept(input.bytes, DEFAULT_MAX_BYTES);

        return decodeText(input);
      }

      if (path === 'office') {
        new SourceRead(signal).accept(input.bytes, DEFAULT_MAX_BYTES);

        if (input.kind === 'spreadsheet') {
          const { decodeSpreadsheet } = await import('../../decoders/spreadsheet.decoder.ts');

          return await decodeSpreadsheet(input.bytes, signal);
        }

        const { decodeOffice } = await import('../../decoders/office.decoder.ts');

        return await decodeOffice(
          { bytes: input.bytes, kind: input.kind as 'document' | 'slides' },
          signal
        );
      }
    } catch (cause) {
      throw orStudyError('internal', 'Source decoding failed')(cause);
    }

    throw featureErrors.unsupported('Source type cannot be processed');
  }
}
