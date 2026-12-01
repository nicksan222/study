/** @file Converts exact captured message content through registered conversion strategies. */

import { StudyError } from '@study/contracts';
import type { messageConversionSchema } from '@study/contracts';
import type { replySnapshotSchema } from '@study/contracts';
import { waitingFor } from '@study/server';
import type { Promisified } from '@study/server';
import { Effect } from 'effect';
import type { Context } from 'effect';

import { Sources } from '#server/features/sources/index';

type SourcesShape = Context.Service.Shape<typeof Sources>;

type ConversionContext = Parameters<SourcesShape['convertDocument']>[2];

/** Converts one captured note and its exact PDF revisions without reading unrelated chat. */
export async function convertCaptured(
  sources: Promisified<SourcesShape>,
  snapshot: typeof replySnapshotSchema.Type,
  conversion: typeof messageConversionSchema.Type,
  context: ConversionContext
) {
  let strategy: ReturnType<typeof Sources.conversionStrategy>;

  try {
    strategy = Sources.conversionStrategy(conversion.strategyId);
  } catch (cause) {
    throw cause instanceof StudyError
      ? cause
      : new StudyError('internal', 'Invalid conversion strategy', { cause });
  }

  const target = snapshot.messages.find(
    (message) => message.versionId === conversion.baseVersionId
  );

  if (!target) throw new StudyError('invalid_input', 'Conversion input is unavailable');

  const parts: string[] = [];

  if (target.text.trim() && strategy.supportedInputs.includes('text')) {
    const document = await sources.convertDocument(
      conversion.strategyId,
      { kind: 'text', text: target.text },
      context
    );

    parts.push(document.blocks.map((block) => block.text).join('\n\n'));
  }

  for (const attachment of target.attachments) {
    const original = await sources.exportRevision({
      sourceId: attachment.sourceId,
      revision: attachment.revision
    });

    if (original.mime !== 'application/pdf' || !strategy.supportedInputs.includes('pdf')) continue;

    const extracted = await sources.extraction({
      sourceId: attachment.sourceId,
      revision: attachment.revision,
      snapshotId: attachment.snapshotId
    });
    // Reuse the exact durable extraction instead of transcribing the same PDF twice.
    const document =
      extracted.document.meta.provider === conversion.strategyId
        ? extracted.document
        : await sources.convertDocument(
            conversion.strategyId,
            { kind: 'pdf', bytes: original.bytes },
            context
          );

    parts.push(document.blocks.map((block) => block.text).join('\n\n'));
  }

  const text = parts.filter((part) => part.trim()).join('\n\n');

  if (!text.trim() || [...text].length > 100_000)
    throw new StudyError('invalid_input', 'Conversion returned empty or oversized text');

  return { requestId: snapshot.requestId, text, citations: [] };
}

/** Effect entry point for workflow callers that have not moved to `convertCaptured`. */
export const convertCapturedMessage = (
  snapshot: typeof replySnapshotSchema.Type,
  conversion: typeof messageConversionSchema.Type,
  context: ConversionContext
) =>
  Effect.flatMap(waitingFor({ sources: Sources }), (waiting) =>
    waiting(async ({ sources }) => convertCaptured(sources, snapshot, conversion, context))()
  );
