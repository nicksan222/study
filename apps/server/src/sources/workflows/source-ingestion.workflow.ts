import { StepFailedError, Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import { documentSchema, errorKindSchema, isRetryable, StudyError } from '@study/contracts';
import type { Document, ErrorKind, SourceKind, SourcePublicationRequested } from '@study/contracts';

import { AgentRunner } from '../../core/ai/agent-runner.service.ts';
import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import { decoderPath } from '../decoders/capability.decoder.ts';
import { checkInput, DEFAULT_MAX_BYTES, orStudyError } from '../decoders/common.decoder.ts';
import { decodeHtml } from '../decoders/html.decoder.ts';
import { fetchLink } from '../decoders/link.decoder.ts';
import { decodeOffice } from '../decoders/office.decoder.ts';
import { decodeSpreadsheet } from '../decoders/spreadsheet.decoder.ts';
import { decodeText } from '../decoders/text.decoder.ts';
import { decodingKind, SourcesService } from '../sources.service.ts';
import type { ConversionContext } from '../sources.service.ts';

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
@Workflow('sources.ingestion')
export class SourceIngestionWorkflow {
  constructor(
    private readonly sources: SourcesService,
    private readonly settings: SettingsService,
    private readonly agents: AgentRunner
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input) as OutboxEventOf<'SourceProcessingRequested'>;
    const fetched = await ctx
      .step('fetch-source', ({ signal }) =>
        outcome(async () => {
          assertCurrent(this.sources, event);
          const snapshot = this.sources.sourceSnapshot({
            id: event.sourceId,
            revision: event.inputVersion
          });

          if (snapshot.kind !== 'link') return null;

          if (snapshot.uri === null) throw new StudyError('invalid_input', 'Link has no URI');

          const page = await fetchLink(snapshot.uri, {
            maxBytes: DEFAULT_MAX_BYTES,
            signal
          });

          return { ...page, bytes: page.bytes.toBase64() };
        })
      )
      .catch(exhausted);
    const strategy = fetched.ok
      ? await ctx
          .step('resolve-conversion-strategy', () =>
            outcome(() => {
              if (this.decodingInput(event, fetched.value).kind !== 'pdf') return null;

              return this.sources.conversionStrategyForInput(
                this.settings.textConversionStrategy(),
                'pdf'
              ).id;
            })
          )
          .catch(exhausted)
      : fetched;
    const decoded = strategy.ok
      ? await ctx
          .step('decode-source', ({ signal }) =>
            outcome(async () => {
              assertCurrent(this.sources, event);
              const source = this.decodingInput(event, fetched.ok ? fetched.value : null);

              return encodeDocument(await this.decode(source, strategy.value, signal));
            })
          )
          .catch(exhausted)
      : strategy;

    return settle(ctx, this.sources, event, decoded);
  }

  /** The retained capture, or for a link the page fetched for it. */
  private decodingInput(
    event: OutboxEventOf<'SourceProcessingRequested'>,
    page: FetchedPage | null
  ): DecodingInput {
    if (!page)
      return this.sources.sourceSnapshot({ id: event.sourceId, revision: event.inputVersion });

    const bytes = Uint8Array.fromBase64(page.bytes);

    return { bytes, uri: page.url, ...decodingKind(page.name, bytes, page.mime, page.mime) };
  }

  /** Decodes locally, or transcribes a PDF or an image with the model. */
  private async decode(
    input: DecodingInput,
    strategy: string | null,
    signal: AbortSignal
  ): Promise<Document> {
    const path = decoderPath(input);

    if (path === 'vision') {
      const context: ConversionContext = {
        generate: (agent, data) =>
          this.agents.run(agent, data, { signal, maxRetries: 0, recordInput: false })
      };

      if (input.kind !== 'pdf') return this.sources.transcribeImage(input, context);

      if (strategy === null)
        throw new StudyError('config', 'PDF conversion strategy is unavailable');

      return this.sources.convertDocument(strategy, { kind: 'pdf', bytes: input.bytes }, context);
    }

    try {
      if (path === 'html') {
        checkInput(input.bytes, DEFAULT_MAX_BYTES);

        return decodeHtml({ bytes: input.bytes, url: input.uri ?? undefined });
      }

      if (path === 'text') {
        checkInput(input.bytes, DEFAULT_MAX_BYTES);

        return decodeText(input);
      }

      if (path === 'office') {
        checkInput(input.bytes, DEFAULT_MAX_BYTES, signal);

        if (input.kind === 'spreadsheet') return await decodeSpreadsheet(input.bytes, signal);

        return await decodeOffice(
          { bytes: input.bytes, kind: input.kind as 'document' | 'slides' },
          signal
        );
      }
    } catch (cause) {
      throw orStudyError('internal', 'Source decoding failed')(cause);
    }

    throw new StudyError('unsupported', 'Source type cannot be processed');
  }
}

/** A journaled step outcome: a domain failure is recorded once instead of being retried. */
export type StepOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly kind: ErrorKind; readonly message: string };

/** Failures the user resolves elsewhere (sign-in, setup, cancellation) settle without a notice. */
const silentFailures: readonly ErrorKind[] = ['auth', 'config', 'model_unavailable', 'cancelled'];

/**
 * Runs `work`, returning a non-retryable `StudyError` as a failed outcome. Retryable kinds and
 * unexpected errors are rethrown so the step retries them.
 */
export async function outcome<T>(work: () => T | Promise<T>): Promise<StepOutcome<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (!(error instanceof StudyError) || isRetryable(error.kind)) throw error;

    return { ok: false, kind: errorKindSchema.parse(error.kind), message: error.message };
  }
}

/** A step that kept failing transiently until its retries ran out, as a failed outcome. */
export function exhausted(error: unknown): StepOutcome<never> {
  if (!(error instanceof StepFailedError)) throw error;

  return { ok: false, kind: 'transient', message: error.cause.message };
}

/** The document as journaled text. */
export function encodeDocument(document: Document): string {
  return JSON.stringify(document);
}

/**
 * Publishes the decoded document for the event's request, or records the failure once and fails
 * the run with it.
 */
export async function settle(
  ctx: WorkflowContext,
  sources: SourcesService,
  event: SourcePublicationRequested,
  decoded: StepOutcome<string>
): Promise<string> {
  const published = decoded.ok
    ? await ctx
        .step('publish-source', ({ attempt }) =>
          outcome(() =>
            String(
              sources.publishSourceDocument({
                event,
                document: documentSchema.parse(JSON.parse(decoded.value)),
                owner: { instanceId: ctx.workflowId, step: 'publish-source', attempt }
              })
            )
          )
        )
        .catch(exhausted)
    : decoded;

  if (published.ok) return published.value;

  if (!silentFailures.includes(published.kind))
    await ctx.step('notice-source-failure', ({ attempt }) => {
      try {
        sources.noticeSourceProcessingFailure(event, {
          instanceId: ctx.workflowId,
          step: 'notice-source-failure',
          attempt
        });
      } catch (error) {
        if (!(error instanceof StudyError) || !['not_found', 'cancelled'].includes(error.kind))
          throw error;
      }
    });

  throw new StudyError(published.kind, published.message);
}

/** Fails with `invalid_input` unless the event still names the source's current request. */
export function assertCurrent(
  sources: SourcesService,
  event: SourcePublicationRequested,
  documentId?: string
): void {
  const state = sources.processingState(event.sourceId);

  if (
    state.revision !== event.inputVersion ||
    state.requestId !== event.requestId ||
    (documentId !== undefined && String(state.documentId) !== documentId)
  )
    throw new StudyError('invalid_input', 'Source processing is stale');
}
