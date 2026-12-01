/** @file Owns ingestion within this feature. */

import {
  StudyError,
  contentSnapshotIdSchema,
  conversionStrategyIdSchema,
  detectedMime,
  documentSchema,
  failureSchema,
  sniff,
  sourceProcessingRequestedSchema
} from '@study/contracts';
import {
  agentGeneration,
  defineWorkflow,
  defineWorkflowHandler,
  fetchPage,
  fromAsync,
  generateAgent,
  isFailure
} from '@study/server';
import type { AsyncContext, WorkflowContext } from '@study/server';
import { Effect, Schema } from 'effect';

import { Settings } from '#server/features/settings/index';
import { visionTranscriptionAgent } from '#server/features/sources/agents/vision-transcription';
import { decoderPath } from '#server/features/sources/decoders/capability';
import { DEFAULT_MAX_BYTES, checkInput } from '#server/features/sources/decoders/common';
import { decodeHtml } from '#server/features/sources/decoders/html';
import { decodeOffice } from '#server/features/sources/decoders/office';
import { decodeSpreadsheet } from '#server/features/sources/decoders/spreadsheet';
import { decodeText } from '#server/features/sources/decoders/text';
import { visionDocument } from '#server/features/sources/decoders/vision';
import { Sources } from '#server/features/sources/service/index';

export const sourceIngestionWorkflow = defineWorkflow({
  name: 'source-ingestion',
  version: 1,
  payload: Schema.Struct({ event: sourceProcessingRequestedSchema }),
  success: contentSnapshotIdSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

/** Decodes one retained source capture and checkpoints its guarded publication. */
export const sourceIngestionRegistration = defineWorkflowHandler(sourceIngestionWorkflow, {
  workload: 'bulk',
  uses: {
    sources: Sources,
    vision: agentGeneration(visionTranscriptionAgent),
    web: Effect.succeed({ fetchPage })
  },
  execute: async (context, { event }) => {
    async function currentRequest({ sources }: AsyncContext<{ sources: typeof Sources }>) {
      const state = await sources.sourceProcessing(event.sourceId);

      if (state.revision !== event.inputVersion || state.requestId !== event.requestId)
        throw new StudyError('invalid_input', 'Source processing is stale');
    }

    try {
      await currentRequest(context);
      const snapshot = await context.sources.sourceSnapshot({
        id: event.sourceId,
        revision: event.inputVersion
      });
      const fetched =
        snapshot.kind === 'link'
          ? await context.step(
              {
                name: 'fetch-source',
                success: Schema.Struct({
                  url: Schema.String,
                  bytes: Schema.Uint8Array,
                  mime: Schema.String,
                  name: Schema.String
                }),
                retry: 'resumable'
              },
              async (inner) => {
                await currentRequest(inner);

                if (snapshot.uri === null) throw new StudyError('invalid_input', 'Link has no URI');

                return inner.web.fetchPage(snapshot.uri, { maxBytes: DEFAULT_MAX_BYTES });
              }
            )
          : null;

      /** Reconciles fetched MIME and sniffed content before choosing a decoder or PDF strategy. */
      function decodingInput() {
        if (!fetched) return snapshot;

        const detected = sniff(fetched.name, fetched.bytes);
        const declared = detectedMime(fetched.mime);

        return {
          ...snapshot,
          bytes: fetched.bytes,
          uri: fetched.url,
          ...(detected.kind !== 'other' && (detected.kind !== 'text' || declared.kind === 'other')
            ? detected
            : declared),
          ...(fetched.mime === 'text/html' && ['text', 'code', 'other'].includes(detected.kind)
            ? { kind: 'web' as const, mime: 'text/html' }
            : {})
        };
      }

      const input = decodingInput();
      const conversionStrategyId =
        input.kind === 'pdf'
          ? await context.step(
              { name: 'resolve-source-conversion-strategy', success: conversionStrategyIdSchema },
              async ({ atomic }) => {
                const preferences = atomic((tx) => Settings.workspacePreferencesInTransaction(tx));

                try {
                  return Sources.conversionStrategyForInput(
                    preferences.textConversionStrategy,
                    'pdf'
                  ).id;
                } catch (cause) {
                  if (cause instanceof StudyError) throw cause;

                  throw new StudyError('internal', 'Invalid conversion strategy', { cause });
                }
              }
            )
          : null;
      const document = await context.step(
        { name: 'decode-source', success: documentSchema, retry: 'resumable' },
        async (inner) => {
          await currentRequest(inner);

          const path = decoderPath(input);

          if (path === 'html')
            return decodeLocally('HTML decoding failed', () => {
              checkInput(input.bytes, DEFAULT_MAX_BYTES);

              return decodeHtml({ bytes: input.bytes, url: input.uri ?? undefined });
            });

          if (path === 'text')
            return decodeLocally('Text decoding failed', () => {
              checkInput(input.bytes, DEFAULT_MAX_BYTES);

              return decodeText(input);
            });

          if (path === 'office') {
            const kind = input.kind as 'document' | 'slides' | 'spreadsheet';

            return decodeLocally('Office decoding failed', () => {
              checkInput(input.bytes, DEFAULT_MAX_BYTES, inner.signal);

              if (kind === 'spreadsheet') return decodeSpreadsheet(input.bytes, inner.signal);

              return decodeOffice({ bytes: input.bytes, kind }, inner.signal);
            });
          }

          if (path !== 'vision')
            throw new StudyError('unsupported', 'Source type cannot be processed');

          if (input.kind === 'pdf') {
            if (conversionStrategyId === null)
              throw new StudyError('config', 'PDF conversion strategy is unavailable');

            return inner.sources.convertDocument(
              conversionStrategyId,
              { kind: 'pdf', bytes: input.bytes },
              {
                generate: (definition, data) =>
                  generateAgent(definition, data, {
                    maxRetries: 0,
                    preflight: fromAsync(() => currentRequest(inner))
                  })
              }
            );
          }

          const pageCount = 1;

          await currentRequest(inner);
          const result = await inner.vision.generate(
            {
              prompt: `Transcribe all ${pageCount} page(s) in order.`,
              data: input.bytes,
              mediaType: input.mime
            },
            { maxRetries: 0, preflight: () => currentRequest(inner) }
          );

          return decodeLocally('Vision decoding failed', () =>
            visionDocument(result.pages, pageCount)
          );
        }
      );

      return await publishSource(context, event, document);
    } catch (error) {
      return noticeSourceFailure(context, event, error);
    }
  },
  triggers: [
    {
      subscription: 'source-ingestion',
      event: 'SourceProcessingRequested',
      emits: ['SourceIndexed', 'SourceProcessingFailed']
    }
  ]
});

export const { handler: sourceIngestionHandler } = sourceIngestionRegistration;

/** Run one local decoder, keeping domain failures and classifying anything else. */
async function decodeLocally<T>(message: string, decode: () => T | Promise<T>) {
  try {
    return await decode();
  } catch (cause) {
    if (cause instanceof StudyError) throw cause;

    throw new StudyError('internal', message, { cause });
  }
}

type SourceWorkflow = WorkflowContext<{ sources: typeof Sources }>;

async function noticeSourceFailure(
  { publish }: SourceWorkflow,
  event: typeof sourceProcessingRequestedSchema.Type,
  error: unknown
): Promise<never> {
  if (!isFailure(error)) throw error;

  if (!['auth', 'config', 'model_unavailable', 'cancelled'].includes(error.kind))
    await publish({ name: 'notice-source-failure', success: Schema.Void }, async ({ sources }) => {
      try {
        await sources.noticeSourceProcessingFailure(event);
      } catch (cause) {
        if (!isFailure(cause) || cause.kind !== 'not_found') throw cause;
      }
    });

  throw error;
}

function publishSource(
  { publish }: SourceWorkflow,
  event: typeof sourceProcessingRequestedSchema.Type,
  document: typeof documentSchema.Type
) {
  return publish({ name: 'publish-source', success: contentSnapshotIdSchema }, ({ sources }) =>
    sources.publishSourceDocument({ event, document })
  );
}
