/** @file Converts exact captured message content through registered conversion strategies. */

import { StudyError } from '@study/contracts';
import type { messageConversionSchema } from '@study/contracts';
import type { replySnapshotSchema } from '@study/contracts';
import type { Promisified } from '@study/server';
import type { Context } from 'effect';

import { Sources } from '#server/features/sources/index';

type SourcesShape = Context.Service.Shape<typeof Sources>;

type ConversionContext = Parameters<SourcesShape['convertDocument']>[2];

type Conversion = typeof messageConversionSchema.Type;

type Strategy = ReturnType<typeof Sources.conversionStrategy>;

type Attachment = (typeof replySnapshotSchema.Type)['messages'][number]['attachments'][number];

/** Resolves the registered strategy, reporting an unknown or broken registry entry as internal. */
function resolveStrategy(strategyId: Conversion['strategyId']): Strategy {
  try {
    return Sources.conversionStrategy(strategyId);
  } catch (cause) {
    throw cause instanceof StudyError
      ? cause
      : new StudyError('internal', 'Invalid conversion strategy', { cause });
  }
}

function documentText(document: { readonly blocks: readonly { readonly text: string }[] }) {
  return document.blocks.map((block) => block.text).join('\n\n');
}

/** Converts one attached PDF revision, or returns `undefined` when the strategy cannot read it. */
async function convertAttachment(
  sources: Promisified<SourcesShape>,
  attachment: Attachment,
  conversion: Conversion,
  strategy: Strategy,
  context: ConversionContext
) {
  const original = await sources.exportRevision({
    sourceId: attachment.sourceId,
    revision: attachment.revision
  });

  if (original.mime !== 'application/pdf' || !strategy.supportedInputs.includes('pdf')) return;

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

  return documentText(document);
}

/** Joins the converted parts, rejecting a result that is empty or too long to keep. */
function joinParts(parts: readonly string[]) {
  const text = parts.filter((part) => part.trim()).join('\n\n');

  if (!text.trim() || [...text].length > 100_000)
    throw new StudyError('invalid_input', 'Conversion returned empty or oversized text');

  return text;
}

/** Converts one captured note and its exact PDF revisions without reading unrelated chat. */
export async function convertCaptured(
  sources: Promisified<SourcesShape>,
  snapshot: typeof replySnapshotSchema.Type,
  conversion: Conversion,
  context: ConversionContext
) {
  const strategy = resolveStrategy(conversion.strategyId);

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

    parts.push(documentText(document));
  }

  for (const attachment of target.attachments) {
    const part = await convertAttachment(sources, attachment, conversion, strategy, context);

    if (part !== undefined) parts.push(part);
  }

  return { requestId: snapshot.requestId, text: joinParts(parts), citations: [] };
}
