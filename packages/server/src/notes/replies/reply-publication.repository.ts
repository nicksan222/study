import { Injectable } from '@nestjs/common';
import type { Locale } from '@study/localization';
import { anchorSchema } from '@study/server/api';
import { z } from 'zod';

import type { Transaction } from '#core/database/database.service';
import {
  and,
  asc,
  blocks,
  citations,
  content_snapshots,
  eq,
  message_versions,
  messages,
  note_reply_requests,
  notes,
  sources,
  sql
} from '#core/database/index';
import { parseStored, stringify } from '#core/workflows/schema-json.service';

import type { PublishReplyInput } from '../dto/reply-inputs.dto.ts';
import { replySnapshotSchema } from '../entities/reply.entity.ts';
import * as featureErrors from '../errors.ts';
import { selectionReferenceKey } from '../support/selection-reference-key.shared.ts';
import {
  allowsLiteralReferences,
  answerPublicationText,
  generationMatches,
  matchesRequest,
  replyContextMatches,
  replyVersionSelection
} from './reply-identity.repository.ts';
import type { ReceiptCitation, ReplyCitation, SelectedInput } from './reply-publication.types.ts';
import { ReplyStateRepository } from './reply-state.repository.ts';

const publishedReplySchema = replySnapshotSchema.safeExtend({
  publication: z.string().optional(),
  publicationText: z.string().optional()
});

function citationExcerpt(selected: SelectedInput, citation: ReplyCitation) {
  const range = citation.selectedRange;

  if (!range) return undefined;

  return selected.excerpts.find(
    (item) =>
      item.blockOrdinal === citation.blockOrdinal &&
      item.blockId === range.blockId &&
      item.start === range.start &&
      item.end === range.end &&
      item.text.includes(citation.quote)
  );
}

function selectedCitationIdentity(input: SelectedInput['input']) {
  return input.kind === 'source'
    ? { source_id: input.sourceId, authored_version_id: null, source_revision: input.revision }
    : { source_id: null, authored_version_id: input.versionId, source_revision: null };
}

const receiptCitationFields = [
  'marker',
  'source_id',
  'source_name',
  'authored_version_id',
  'source_revision',
  'document_id',
  'block_id',
  'range_start',
  'range_end',
  'anchor',
  'quote'
] as const;

function sameReceiptCitation(
  actual: ReceiptCitation<(typeof receiptCitationFields)[number]>,
  expected: ReceiptCitation<(typeof receiptCitationFields)[number]>
) {
  return receiptCitationFields.every((key) => actual[key] === expected[key]);
}

@Injectable()
export class ReplyPublicationRepository {
  constructor(private readonly state: ReplyStateRepository) {}

  async publish(
    tx: Transaction,
    timestamp: bigint,
    input: PublishReplyInput & { language: Locale }
  ) {
    const invalid = (): never => {
      throw featureErrors.invalidInput('invalid reply publication');
    };

    function assertCitation(citation: (typeof input.citations)[number], markers: Set<number>) {
      if (
        !Number.isInteger(citation.marker) ||
        citation.marker < 1 ||
        citation.marker > 4294967295 ||
        markers.has(citation.marker) ||
        !Number.isSafeInteger(citation.blockOrdinal) ||
        citation.blockOrdinal < 0 ||
        !citation.quote.trim()
      )
        invalid();
    }

    const {
      row,
      result: snapshot,
      note,
      target,
      version
    } = await this.state.replyContext(tx, input.requestId);

    validatePublicationInput();

    function validatePublicationInput() {
      if (!input.text.trim() || [...input.text].length > 100_000) invalid();

      if (allowsLiteralReferences(snapshot, note?.mode)) {
        if (input.citations.length) invalid();

        return;
      }

      const markers = new Set<number>();

      for (const citation of input.citations) {
        assertCitation(citation, markers);

        markers.add(citation.marker);
      }

      const references = new Set(
        Array.from(input.text.matchAll(/\[(\d+)\]/g), (match) => Number(match[1]))
      );

      if (
        references.size !== markers.size ||
        [...references].some((marker) => !markers.has(marker))
      )
        invalid();
    }

    assertPublicationIdentity();

    function assertPublicationIdentity() {
      if (
        !note ||
        !matchesRequest(snapshot, row) ||
        target?.note_id !== note.id ||
        version?.message_id !== target.id ||
        !generationMatches(version, snapshot, target.role)
      )
        invalid();
    }

    const payload = stringify({
      requestId: input.requestId,
      text: input.text,
      citations: input.citations
    });

    const saved = parseStored(publishedReplySchema, row.snapshot);
    const publishedText = answerPublicationText(snapshot, input);

    async function selectedCitation(citation: ReplyCitation) {
      const selected = snapshot.context?.inputs.find(
        (item) =>
          citation.input !== undefined &&
          selectionReferenceKey(item.input) === selectionReferenceKey(citation.input) &&
          item.snapshotId === citation.documentId
      );

      const range = citation.selectedRange;

      if (!selected || !range || selected.snapshotId !== citation.documentId) return invalid();

      const excerpt = citationExcerpt(selected, citation);

      const document = await tx.orm
        .select()
        .from(content_snapshots)
        .where(eq(content_snapshots.id, citation.documentId))
        .get();

      if (
        !excerpt ||
        !document ||
        citation.sourceId !== selectedCitationIdentity(selected.input).source_id
      )
        return invalid();

      return {
        version_id: row.version_id,
        marker: BigInt(citation.marker),
        ...selectedCitationIdentity(selected.input),
        document_id: selected.snapshotId,
        block_id: excerpt.blockId,
        range_start: BigInt(excerpt.start),
        range_end: BigInt(excerpt.end),
        source_name: selected.name,
        anchor: JSON.stringify(excerpt.anchor),
        quote: citation.quote
      };
    }

    async function attachmentCitation(citation: ReplyCitation) {
      if (
        citation.input.kind !== 'source' ||
        citation.sourceId !== citation.input.sourceId ||
        citation.sourceId === null ||
        citation.selectedRange !== undefined
      )
        return invalid();

      const attachment = snapshot.messages
        .flatMap((message) => message.attachments)
        .find(
          (part) =>
            part.sourceId === citation.sourceId &&
            part.snapshotId === citation.documentId &&
            citation.input.kind === 'source' &&
            part.revision === citation.input.revision &&
            part.snapshotId === citation.input.snapshotId
        );

      const source = await tx.orm
        .select()
        .from(sources)
        .where(and(eq(sources.id, citation.sourceId)))
        .get();

      const document = await tx.orm
        .select()
        .from(content_snapshots)
        .where(
          and(
            eq(content_snapshots.id, citation.documentId),
            eq(content_snapshots.source_id, citation.sourceId)
          )
        )
        .get();

      const block = await tx.orm
        .select()
        .from(blocks)
        .where(
          and(
            eq(blocks.document_id, citation.documentId),
            eq(blocks.ordinal, BigInt(citation.blockOrdinal))
          )
        )
        .get();

      if (!attachment || !source || !document || !block || !block.text.includes(citation.quote))
        return invalid();

      const anchor = parseStored(anchorSchema, block.anchor);

      return {
        version_id: row.version_id,
        marker: BigInt(citation.marker),
        source_id: citation.sourceId,
        authored_version_id: null,
        source_revision: attachment.revision,
        document_id: citation.documentId,
        block_id: block.editing_id,
        range_start: null,
        range_end: null,
        source_name: attachment.sourceName,
        anchor: JSON.stringify(anchor),
        quote: citation.quote
      };
    }

    const validated = await Array.fromAsync(input.citations, async (citation) =>
      citation.selectedRange !== undefined
        ? await selectedCitation(citation)
        : await attachmentCitation(citation)
    );

    async function assertPublicationAttachments() {
      for (const item of snapshot.messages.flatMap((message) => message.attachments)) {
        if (
          !(await tx.orm
            .select()
            .from(sources)
            .where(and(eq(sources.id, item.sourceId)))
            .get()) ||
          !(await tx.orm
            .select()
            .from(content_snapshots)
            .where(
              and(
                eq(content_snapshots.id, item.snapshotId),
                eq(content_snapshots.source_id, item.sourceId)
              )
            )
            .get())
        )
          invalid();
      }
    }

    async function assertPublicationReplay() {
      const existing = await tx.orm
        .select()
        .from(citations)
        .where(eq(citations.version_id, row.version_id))
        .orderBy(asc(citations.marker))
        .all();

      const expected = [...validated].sort((a, b) => Number(a.marker - b.marker));

      if (
        saved.publication !== payload ||
        version!.text !== saved.publicationText ||
        existing.length !== expected.length ||
        existing.some((item, i) => !sameReceiptCitation(item, expected[i]!))
      )
        invalid();
    }

    if (version!.status === 'complete') {
      await assertPublicationReplay();

      return row.version_id;
    }

    assertPendingPublication();

    /** Fences publication against unresolved attachments and changes to the captured selection. */
    function assertPendingPublication() {
      if ((snapshot.pendingAttachments?.length ?? 0) > 0 || [...publishedText].length > 100_000)
        invalid();

      if (
        version!.status !== 'pending' ||
        !replyVersionSelection(target!, version!, snapshot) ||
        !replyContextMatches(snapshot, note!)
      )
        invalid();
    }

    await assertPublicationAttachments();

    await tx.orm
      .update(message_versions)
      .set({ text: publishedText, status: 'complete' })
      .where(eq(message_versions.id, row.version_id))
      .run();

    await selectCompletedAnswer();

    /** Selects completed answers and conversions only when their selection policy permits it. */
    async function selectCompletedAnswer() {
      if (
        snapshot.generation?.questionVersionId ||
        (snapshot.generation?.conversion &&
          target!.active_version_id === snapshot.generation.conversion.baseVersionId)
      )
        await tx.orm
          .update(messages)
          .set({ active_version_id: row.version_id })
          .where(eq(messages.id, target!.id))
          .run();
    }

    for (const citation of validated) await tx.orm.insert(citations).values(citation).run();

    await tx.orm
      .update(note_reply_requests)
      .set({
        snapshot: stringify({
          ...saved,
          publication: payload,
          publicationText: publishedText
        })
      })
      .where(eq(note_reply_requests.request_id, row.request_id))
      .run();
    await tx.orm
      .update(notes)
      .set({
        updated_at: timestamp,
        context_revision: sql`${notes.context_revision} + 1`
      })
      .where(eq(notes.id, note!.id))
      .run();

    return row.version_id;
  }
}
