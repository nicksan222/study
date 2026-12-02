/** @file Owns note records, their subject memberships and reusable provisional drafts. */

import type { ProjectId } from '@study/contracts';
import {
  NoteMode,
  StudyError,
  countNotesInputSchema,
  createNoteInputSchema,
  noteIdSchema,
  noteModeSchema,
  notePageInputSchema,
  noteSchema,
  renameNoteInputSchema
} from '@study/contracts';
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
  projects,
  recordings,
  sql
} from '@study/db';
import { defineStore, requireRow, storeMutation, storeQuery, unixSeconds } from '@study/server';
import { Option, Schema } from 'effect';

const projectMembership = (project: ProjectId | null | undefined) =>
  project === undefined
    ? undefined
    : project === null
      ? sql`NOT EXISTS (SELECT 1 FROM ${project_notes} WHERE ${project_notes.note_id} = ${notes.id})`
      : sql`EXISTS (SELECT 1 FROM ${project_notes} WHERE ${project_notes.note_id} = ${notes.id} AND ${project_notes.project_id} = ${project})`;

/** Trims a note title and rejects empty or overlong titles. */
export function noteTitle(value: string) {
  const title = value.trim();

  if (!title || [...title].length > 200)
    throw new StudyError('invalid_input', 'invalid note title');

  return title;
}

export const NoteStore = defineStore({
  name: 'study/NoteNoteStore',
  entity: { singular: 'note', plural: 'notes' },
  make: ({ db, timestampClock }) => {
    const present = (value: typeof notes.$inferSelect) => ({
      projectIds: db.orm
        .select()
        .from(project_notes)
        .where(eq(project_notes.note_id, value.id))
        .all()
        .map((link) => link.project_id),
      id: value.id,
      title: value.title,
      titleSource: value.title_source,
      archivedAt: value.archived_at,
      createdAt: value.created_at,
      updatedAt: value.updated_at
    });
    const find = (id: typeof noteIdSchema.Type) => {
      const value = db.orm.select().from(notes).where(eq(notes.id, id)).get();

      return value ? present(value) : null;
    };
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
      queries: {
        count: storeQuery({
          role: 'required',
          input: countNotesInputSchema,
          output: Schema.BigInt,
          run: (input) =>
            requireRow(
              db.orm
                .select({ count: sql<bigint>`count(*)` })
                .from(notes)
                .where(and(eq(notes.mode, NoteMode.Notebook), projectMembership(input.project)))
                .get()
            ).count
        }),
        note: storeQuery({
          role: 'required',
          input: noteIdSchema,
          output: noteSchema,
          run: find
        }),
        findNote: storeQuery({
          role: 'optional',
          input: noteIdSchema,
          output: Schema.Option(noteSchema),
          run: (id) => Option.fromNullishOr(find(id))
        }),
        findNotebookByTitle: storeQuery({
          role: 'optional',
          input: createNoteInputSchema,
          output: Schema.Option(noteSchema),
          run: (input) =>
            Option.map(
              Option.fromNullishOr(
                db.orm
                  .select()
                  .from(notes)
                  .where(
                    and(
                      eq(notes.title, input.title),
                      eq(notes.mode, NoteMode.Notebook),
                      sql`${notes.archived_at} IS NULL`,
                      projectMembership(input.project ?? null)
                    )
                  )
                  .orderBy(asc(notes.id))
                  .limit(1)
                  .get()
              ),
              present
            )
        }),
        notes: storeQuery({
          role: 'collection',
          input: notePageInputSchema,
          output: Schema.Array(noteSchema),
          run: (input) =>
            db.orm
              .select()
              .from(notes)
              .where(
                and(
                  eq(notes.mode, NoteMode.Notebook),
                  projectMembership(input.project),
                  input.before === undefined
                    ? undefined
                    : or(
                        lt(notes.updated_at, input.before.updatedAt),
                        and(
                          eq(notes.updated_at, input.before.updatedAt),
                          lt(notes.id, input.before.id)
                        )
                      )
                )
              )
              .orderBy(desc(notes.updated_at), desc(notes.id))
              .limit(input.limit)
              .all()
              .map(present)
        })
      },
      mutations: {
        createNote: storeMutation({
          changes: ['notes'],
          input: Schema.Struct({
            ...createNoteInputSchema.fields,
            titleSource: Schema.Literals(['user', 'provisional']),
            mode: Schema.optional(noteModeSchema)
          }),
          output: noteSchema,
          run: (input) => {
            const mode = input.mode ?? NoteMode.Notebook;
            const title = noteTitle(input.title);

            const now = unixSeconds(timestampClock);

            if (
              input.project !== undefined &&
              !db.orm.select().from(projects).where(eq(projects.id, input.project)).get()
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

              if (!reused) throw new StudyError('not_found', 'note not found');

              return present(reused);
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

            return present(created);
          }
        }),
        renameNote: storeMutation({
          changes: ['notes'],
          input: renameNoteInputSchema,
          output: noteSchema,
          run: (input) => {
            const title = noteTitle(input.title);
            const updated = db.orm
              .update(notes)
              .set({
                title,
                title_source: 'user',
                context_revision: sql`${notes.context_revision} + 1`,
                updated_at: unixSeconds(timestampClock)
              })
              .where(eq(notes.id, input.id))
              .returning()
              .get();

            if (!updated) throw new StudyError('not_found', 'note not found');

            return present(updated);
          }
        })
      }
    };
  }
});
