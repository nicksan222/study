/** @file Reads and writes note records, their subject memberships and reusable provisional drafts. */

import type {
  Note,
  NoteId,
  ProjectId,
  countNotesInputSchema,
  createNoteInputSchema,
  notePageInputSchema,
  renameNoteInputSchema
} from '@study/contracts';
import { NoteMode, StudyError } from '@study/contracts';
import {
  and,
  asc,
  desc,
  eq,
  lt,
  messages,
  note_deletions,
  note_pages,
  note_run_contexts,
  notes,
  or,
  project_notes,
  recordings,
  sql
} from '@study/db';
import { requireRow, unixSeconds } from '@study/server';
import type { StoreResources } from '@study/server';

type Row = typeof notes.$inferSelect;

/** A note to create; provisional titles may reuse an empty draft. */
export type CreateNoteInput = typeof createNoteInputSchema.Type & {
  titleSource: 'user' | 'provisional';
  mode?: NoteMode;
};

const projectMembership = (project: ProjectId | null | undefined) =>
  project === undefined
    ? undefined
    : project === null
      ? sql`NOT EXISTS (SELECT 1 FROM ${project_notes} WHERE ${project_notes.note_id} = ${notes.id})`
      : sql`EXISTS (SELECT 1 FROM ${project_notes} WHERE ${project_notes.note_id} = ${notes.id} AND ${project_notes.project_id} = ${project})`;

/** Trims a note title and rejects empty or overlong titles. */
function noteTitle(value: string) {
  const title = value.trim();

  if (!title || [...title].length > 200)
    throw new StudyError('invalid_input', 'invalid note title');

  return title;
}

function notFound(): never {
  throw new StudyError('not_found', 'note not found');
}

/** Note row access over one transaction. */
export function makeNoteRows({ db, timestampClock }: StoreResources) {
  const toNote = (row: Row) =>
    ({
      projectIds: db.orm.query.project_notes
        .findMany({ where: { note_id: row.id }, columns: { project_id: true } })
        .sync()
        .map((link) => link.project_id),
      id: row.id,
      title: row.title,
      titleSource: row.title_source,
      archivedAt: row.archived_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }) satisfies Note;

  // A provisional title alone does not make a note with work reusable, and an
  // Assistant chat is never reused because each start or notebook owns its own chat.
  const reusableDraft = (titleSource: 'user' | 'provisional', mode: NoteMode) =>
    titleSource === 'provisional' && mode === NoteMode.Notebook
      ? db.orm
          .select()
          .from(notes)
          .where(
            and(
              eq(notes.title_source, 'provisional'),
              sql`${notes.archived_at} IS NULL`,
              eq(notes.mode, mode),
              sql`json_array_length(${notes.selection}) = 0`,
              sql`NOT EXISTS (SELECT 1 FROM ${messages} WHERE ${messages.note_id} = ${notes.id})`,
              sql`NOT EXISTS (SELECT 1 FROM ${recordings} WHERE ${recordings.note_id} = ${notes.id})`,
              sql`NOT EXISTS (SELECT 1 FROM ${note_pages} WHERE ${note_pages.note_id} = ${notes.id})`,
              sql`NOT EXISTS (SELECT 1 FROM ${note_run_contexts} WHERE ${note_run_contexts.note_id} = ${notes.id})`,
              sql`NOT EXISTS (SELECT 1 FROM ${note_deletions} WHERE ${note_deletions.note_id} = ${notes.id})`
            )
          )
          .orderBy(desc(notes.id))
          .get()
      : undefined;

  return {
    /** The number of notebook notes in a subject, or outside every subject for `null`. */
    count({ project }: typeof countNotesInputSchema.Type) {
      return requireRow(
        db.orm
          .select({ count: sql<bigint>`count(*)` })
          .from(notes)
          .where(and(eq(notes.mode, NoteMode.Notebook), projectMembership(project)))
          .get()
      ).count;
    },

    /** The note, or `not_found`. */
    note(id: NoteId) {
      const row = db.orm.query.notes.findFirst({ where: { id } }).sync();

      return row ? toNote(row) : notFound();
    },

    /** The earliest active notebook with exactly this title in the same subject. */
    findNotebookByTitle({ title, project }: typeof createNoteInputSchema.Type) {
      const row = db.orm
        .select()
        .from(notes)
        .where(
          and(
            eq(notes.title, title),
            eq(notes.mode, NoteMode.Notebook),
            sql`${notes.archived_at} IS NULL`,
            projectMembership(project ?? null)
          )
        )
        .orderBy(asc(notes.id))
        .limit(1)
        .get();

      return row && toNote(row);
    },

    /** One page of notebook notes, most recently updated first. */
    notes({ limit, project, before }: typeof notePageInputSchema.Type) {
      return db.orm
        .select()
        .from(notes)
        .where(
          and(
            eq(notes.mode, NoteMode.Notebook),
            projectMembership(project),
            before === undefined
              ? undefined
              : or(
                  lt(notes.updated_at, before.updatedAt),
                  and(eq(notes.updated_at, before.updatedAt), lt(notes.id, before.id))
                )
          )
        )
        .orderBy(desc(notes.updated_at), desc(notes.id))
        .limit(limit)
        .all()
        .map(toNote);
    },

    createNote(input: CreateNoteInput) {
      const mode = input.mode ?? NoteMode.Notebook;
      const title = noteTitle(input.title);
      const now = unixSeconds(timestampClock);

      if (
        input.project !== undefined &&
        !db.orm.query.projects.findFirst({ where: { id: input.project } }).sync()
      )
        throw new StudyError('not_found', 'Collection not found');

      // This lookup and insertion share the caller's immediate transaction.
      const draft = reusableDraft(input.titleSource, mode);

      if (draft) {
        db.orm.delete(project_notes).where(eq(project_notes.note_id, draft.id)).run();

        if (input.project !== undefined)
          db.orm
            .insert(project_notes)
            .values({ project_id: input.project, note_id: draft.id })
            .run();

        const reused = db.orm
          .update(notes)
          .set({ title, updated_at: now })
          .where(eq(notes.id, draft.id))
          .returning()
          .get();

        return reused ? toNote(reused) : notFound();
      }

      const created = db.orm
        .insert(notes)
        .values({
          title,
          title_source: input.titleSource,
          mode,
          created_at: now,
          updated_at: now
        })
        .returning()
        .get();

      if (input.project !== undefined)
        db.orm
          .insert(project_notes)
          .values({ project_id: input.project, note_id: created.id })
          .run();

      return toNote(created);
    },

    /** Gives the note a user title and invalidates its captured context. */
    renameNote({ id, title }: typeof renameNoteInputSchema.Type) {
      const updated = db.orm
        .update(notes)
        .set({
          title: noteTitle(title),
          title_source: 'user',
          context_revision: sql`${notes.context_revision} + 1`,
          updated_at: unixSeconds(timestampClock)
        })
        .where(eq(notes.id, id))
        .returning()
        .get();

      return updated ? toNote(updated) : notFound();
    }
  };
}
