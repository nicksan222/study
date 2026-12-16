import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import {
  and,
  asc,
  citations,
  eq,
  inArray,
  message_parts,
  message_section_titles,
  message_versions,
  messages,
  note_deletions,
  note_materials,
  note_merges,
  note_pages,
  note_question_answers,
  note_sources,
  notes,
  page_transform_requests,
  project_notes,
  sql
} from '#core/database/index';
import { parseStored, stringify } from '#core/workflows/schema-json.service';

import type { MessageId, NoteId } from '../../api/ids.ts';
import type { MergeNotesInput } from '../dto/note-inputs.dto.ts';
import { selectionTargetsSchema } from '../entities/note-context.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import * as featureErrors from '../errors.ts';
import type { MessageRow } from '../notes.types.ts';
import type { Copies, MergedLinks, MessageCopyInput } from './note-merge.types.ts';

function remapped<T>(id: T | null, copies: Map<T, T>): T | null {
  return id === null ? null : (copies.get(id) ?? null);
}

function copied<T>(id: T, copies: Map<T, T>): T {
  const copy = copies.get(id);

  if (copy === undefined) throw featureErrors.internalFailure('Merged history is incomplete');

  return copy;
}

function distinctNoteIds(noteIds: readonly NoteId[]): NoteId[] {
  const ids = [...new Set(noteIds)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  if (ids.length < 2 || ids.length !== noteIds.length)
    throw featureErrors.invalidInput('Select distinct notes to merge');

  return ids;
}

/** Manual note merges: receipts, the merged note and independent copies of each history. */
@Injectable()
export class NoteMergeRepository {
  /** Creates the merged note once per intent, archiving the originals; a replay returns it. */
  async merge(
    tx: Transaction,
    { noteIds, intentKey }: MergeNotesInput,
    now: bigint
  ): Promise<{ id: NoteId; created: boolean }> {
    const ids = distinctNoteIds(noteIds);
    const intent = JSON.stringify(ids.map(String));
    const receipt = await tx.orm
      .select()
      .from(note_merges)
      .where(eq(note_merges.intent_key, intentKey))
      .get();

    if (receipt) {
      if (receipt.note_ids !== intent) throw featureErrors.invalidInput('Merge intent changed');

      return { id: receipt.note_id, created: false };
    }

    const originals = await tx.orm.select().from(notes).where(inArray(notes.id, ids)).all();

    if (originals.length !== ids.length) throw featureErrors.notFound('Note not found');

    if (originals.some((row) => row.mode !== NoteMode.Notebook || row.archived_at !== null))
      throw featureErrors.invalidInput('Only active notebook notes can be merged');

    if (
      await tx.orm.select().from(note_deletions).where(inArray(note_deletions.note_id, ids)).get()
    )
      throw featureErrors.invalidInput('Note deletion is in progress');

    if (
      await tx.orm
        .select()
        .from(page_transform_requests)
        .where(
          and(
            inArray(page_transform_requests.note_id, ids),
            eq(page_transform_requests.cancelled, false),
            sql`${page_transform_requests.result_version_id} IS NULL`
          )
        )
        .get()
    )
      throw featureErrors.invalidInput('Finish or cancel page generation before merging');

    const selections = [
      ...new Map(
        originals
          .flatMap((row) => parseStored(selectionTargetsSchema, row.selection))
          .map((target) => [stringify(target), target])
      ).values()
    ];

    if (selections.length > 20)
      throw featureErrors.invalidInput('Too many selected inputs to merge');

    const created = await tx.orm
      .insert(notes)
      .values({
        title: [...originals.map((row) => row.title).join(' · ')].slice(0, 200).join(''),
        selection: stringify(selections),
        title_source: 'provisional',
        created_at: now,
        updated_at: now
      })
      .returning()
      .get();

    for (const link of await tx.orm
      .select()
      .from(project_notes)
      .where(inArray(project_notes.note_id, ids))
      .all())
      await tx.orm
        .insert(project_notes)
        .values({ ...link, note_id: created.id })
        .onConflictDoNothing()
        .run();

    await tx.orm.update(notes).set({ archived_at: now }).where(inArray(notes.id, ids)).run();
    await tx.orm
      .insert(note_merges)
      .values({ intent_key: intentKey, note_ids: intent, note_id: created.id })
      .run();

    return { id: created.id, created: true };
  }

  /** Page, source and material links of the notes, in note and position order. */
  async links(tx: Transaction, ids: readonly NoteId[]): Promise<MergedLinks> {
    return {
      pages: await tx.orm
        .select({ id: note_pages.page_id, archivedAt: note_pages.archived_at })
        .from(note_pages)
        .where(inArray(note_pages.note_id, [...ids]))
        .orderBy(asc(note_pages.note_id), asc(note_pages.position))
        .all(),
      sources: await tx.orm
        .select({ id: note_sources.source_id, archivedAt: note_sources.archived_at })
        .from(note_sources)
        .where(inArray(note_sources.note_id, [...ids]))
        .orderBy(asc(note_sources.note_id), asc(note_sources.position))
        .all(),
      materials: (
        await tx.orm
          .select({ id: note_materials.material_id })
          .from(note_materials)
          .where(inArray(note_materials.note_id, [...ids]))
          .orderBy(asc(note_materials.note_id), asc(note_materials.position))
          .all()
      ).map((row) => row.id)
    };
  }

  /** Copies every message, part and version of the notes into the target, remapping links. */
  async copyMessages(tx: Transaction, input: MessageCopyInput): Promise<void> {
    const recordingIds = new Map(
      input.recordingCopies.map((row) => [row.originalId, row.copiedId])
    );
    const rows = await tx.orm
      .select()
      .from(messages)
      .where(inArray(messages.note_id, [...input.noteIds]))
      .orderBy(asc(messages.id))
      .all();
    const copies: Copies = { messages: new Map(), versions: new Map(), parts: new Map() };

    for (const row of rows) {
      const { id, ...values } = row;
      const created = await tx.orm
        .insert(messages)
        .values({
          ...values,
          capture_key: null,
          note_id: input.targetNoteId,
          reply_to: null,
          thread_root: null,
          active_version_id: null,
          question_version_id: null,
          recording_id: remapped(row.recording_id, recordingIds)
        })
        .returning()
        .get();

      copies.messages.set(id, created.id);
      await this.copyParts(tx, id, created.id, copies.parts);
      await this.copyVersions(tx, id, created.id, copies.versions);
    }

    await this.copyLinks(tx, rows, copies);
    await this.copyQuestions(tx, copies);
  }

  private async copyParts(
    tx: Transaction,
    originalId: MessageId,
    copiedId: MessageId,
    parts: Copies['parts']
  ): Promise<void> {
    for (const { id, ...part } of await tx.orm
      .select()
      .from(message_parts)
      .where(eq(message_parts.message_id, originalId))
      .all()) {
      const copy = await tx.orm
        .insert(message_parts)
        .values({ ...part, message_id: copiedId })
        .returning()
        .get();

      parts.set(id, copy.id);
    }
  }

  private async copyVersions(
    tx: Transaction,
    originalId: MessageId,
    copiedId: MessageId,
    versions: Copies['versions']
  ): Promise<void> {
    for (const { id, ...version } of await tx.orm
      .select()
      .from(message_versions)
      .where(eq(message_versions.message_id, originalId))
      .orderBy(asc(message_versions.number), asc(message_versions.id))
      .all()) {
      if (version.status === 'pending' || version.status === 'writing')
        throw featureErrors.invalidInput('Wait for note work to finish before merging');

      const copy = await tx.orm
        .insert(message_versions)
        .values({
          ...version,
          message_id: copiedId,
          generation_request_id: null,
          based_on: null
        })
        .returning()
        .get();

      versions.set(id, copy.id);

      const title = await tx.orm
        .select()
        .from(message_section_titles)
        .where(eq(message_section_titles.version_id, id))
        .get();

      if (title)
        await tx.orm
          .insert(message_section_titles)
          .values({ version_id: copy.id, title: title.title })
          .run();

      for (const citation of await tx.orm
        .select()
        .from(citations)
        .where(eq(citations.version_id, id))
        .all())
        await tx.orm
          .insert(citations)
          .values({ ...citation, version_id: copy.id })
          .run();
    }
  }

  private async copyLinks(
    tx: Transaction,
    rows: readonly MessageRow[],
    copies: Copies
  ): Promise<void> {
    for (const row of rows) {
      await tx.orm
        .update(messages)
        .set({
          reply_to: remapped(row.reply_to, copies.messages),
          thread_root: remapped(row.thread_root, copies.parts),
          active_version_id: remapped(row.active_version_id, copies.versions),
          question_version_id: remapped(row.question_version_id, copies.versions)
        })
        .where(eq(messages.id, copied(row.id, copies.messages)))
        .run();

      for (const version of await tx.orm
        .select()
        .from(message_versions)
        .where(eq(message_versions.message_id, row.id))
        .all())
        if (version.based_on !== null)
          await tx.orm
            .update(message_versions)
            .set({ based_on: copies.versions.get(version.based_on) ?? version.based_on })
            .where(eq(message_versions.id, copied(version.id, copies.versions)))
            .run();
    }
  }

  private async copyQuestions(tx: Transaction, copies: Copies): Promise<void> {
    for (const [original, copy] of copies.versions) {
      const answer = await tx.orm
        .select()
        .from(note_question_answers)
        .where(eq(note_question_answers.version_id, original))
        .get();

      if (
        answer &&
        copies.versions.has(answer.answer_version_id) &&
        copies.messages.has(answer.answer_message_id)
      )
        await tx.orm
          .insert(note_question_answers)
          .values({
            ...answer,
            version_id: copy,
            request_id: crypto.randomUUID(),
            answer_version_id: copied(answer.answer_version_id, copies.versions),
            answer_message_id: copied(answer.answer_message_id, copies.messages)
          })
          .run();
    }
  }
}
