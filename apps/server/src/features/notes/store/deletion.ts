/** @file Persists idempotent note deletion barriers and content-free cleanup status. */

import { StudyError, errorKindSchema, noteDeletionSchema, noteIdSchema } from '@study/contracts';
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { defineStore, storeMutation, storeQuery, unixSeconds } from '@study/server';
import { Option, Schema } from 'effect';

import { makeDiscardPending } from './pending.ts';

export const NoteDeletionStore = defineStore({
  name: 'study/NoteDeletionStore',
  entity: { singular: 'noteDeletion', plural: 'noteDeletions' },
  make: (resources) => {
    const { db, clock } = resources;
    const discardPending = makeDiscardPending(resources);

    /** Removes explicitly retired private note captures without deleting note messages. */
    function scrubRequest(requestId: string) {
      const reply = db.orm
        .select({ message: s.messages, version: s.message_versions })
        .from(s.note_reply_requests)
        .innerJoin(s.message_versions, eq(s.message_versions.id, s.note_reply_requests.version_id))
        .innerJoin(s.messages, eq(s.messages.id, s.message_versions.message_id))
        .where(eq(s.note_reply_requests.request_id, requestId))
        .get();

      // Older generated versions obtain their content-free identity before payload removal.
      if (
        reply &&
        reply.version.status === 'complete' &&
        reply.version.generation_request_id === null
      )
        db.orm
          .update(s.message_versions)
          .set({ generation_request_id: requestId })
          .where(eq(s.message_versions.id, reply.version.id))
          .run();

      if (reply && reply.version.status !== 'complete')
        discardPending(reply.message, reply.version);

      db.orm
        .delete(s.note_reply_requests)
        .where(eq(s.note_reply_requests.request_id, requestId))
        .run();

      db.orm.delete(s.note_run_contexts).where(eq(s.note_run_contexts.request_id, requestId)).run();
    }

    function read(id: typeof noteIdSchema.Type) {
      const row = db.orm
        .select()
        .from(s.note_deletions)
        .where(eq(s.note_deletions.note_id, id))
        .get();

      return row
        ? {
            noteId: id,
            operationId: row.operation_id,
            status: row.status,
            errorKind:
              row.error_kind === null
                ? null
                : Schema.decodeUnknownSync(errorKindSchema)(row.error_kind),
            attempt: Number(row.attempt),
            completedAt: row.completed_at
          }
        : undefined;
    }

    function assertCaptureRemovable(id: string) {
      const retained = db.orm.get(sql`
        SELECT 1 FROM ${s.material_evidence_inputs} i
        LEFT JOIN ${s.material_generation_requests} r ON r.id=i.request_id
        WHERE i.note_context_id=${id} AND (i.version_id IS NOT NULL OR r.cancelled=0)
        UNION ALL
        SELECT 1 FROM ${s.learning_practice_inputs} i
        JOIN ${s.learning_practice_slots} p ON p.id=i.slot_id
        JOIN ${s.learning_practice_controls} c ON c.project_id=p.project_id AND c.epoch=p.epoch
        WHERE i.note_context_id=${id} AND p.status IN ('pending','ready') AND c.enabled=1
        UNION ALL
        SELECT 1 FROM ${s.page_transform_requests} r
        JOIN json_each(r.request, '$.studyNotes.inputs') j
        WHERE r.cancelled=0 AND r.result_version_id IS NULL
          AND json_extract(j.value, '$.kind')='note'
          AND json_extract(j.value, '$.contextId')=${id}
        LIMIT 1
      `);

      if (retained)
        throw new StudyError('invalid_input', 'Practice retains note evidence', {
          resource: 'note_practice_evidence'
        });
    }

    return {
      queries: {
        noteDeletion: storeQuery({
          role: 'required',
          input: noteIdSchema,
          output: noteDeletionSchema,
          run: read
        }),
        findNoteDeletion: storeQuery({
          role: 'optional',
          input: noteIdSchema,
          output: Schema.Option(noteDeletionSchema),
          run: (id) => Option.fromNullishOr(read(id))
        })
      },
      mutations: {
        retainCorrelations: storeMutation({
          changes: ['notes'],
          input: Schema.Struct({
            noteId: noteIdSchema,
            correlations: Schema.Array(Schema.String)
          }),
          output: Schema.Void,
          run: ({ noteId, correlations }) => {
            for (const id of correlations)
              db.orm
                .insert(s.note_deletion_correlations)
                .values({ correlation_id: id, note_id: noteId })
                .onConflictDoNothing()
                .run();
          }
        }),
        accept: storeMutation({
          changes: ['notes'],
          input: Schema.Struct({ noteId: noteIdSchema, operationId: Schema.String }),
          output: noteDeletionSchema,
          run: ({ noteId, operationId }) => {
            if (!db.orm.select().from(s.notes).where(eq(s.notes.id, noteId)).get())
              throw new StudyError('not_found', 'Note is unavailable');

            db.orm
              .insert(s.note_deletions)
              .values({
                note_id: noteId,
                operation_id: operationId,
                status: 'pending',
                created_at: unixSeconds(clock)
              })
              .run();

            return read(noteId)!;
          }
        }),
        retireCaptures: storeMutation({
          changes: ['notes'],
          input: Schema.Array(Schema.String),
          output: Schema.Void,
          run: (ids) => {
            for (const id of ids) {
              assertCaptureRemovable(id);
              const captured = db.orm
                .select()
                .from(s.note_run_contexts)
                .where(eq(s.note_run_contexts.request_id, id))
                .get();

              if (captured)
                db.orm
                  .insert(s.note_retired_intents)
                  .values({
                    note_id: captured.note_id,
                    intent_key: captured.intent_key,
                    request_id: id,
                    reason: 'note_deleted'
                  })
                  .onConflictDoNothing()
                  .run();

              scrubRequest(id);
            }
          }
        }),
        removeNote: storeMutation({
          changes: ['notes'],
          input: noteIdSchema,
          output: Schema.Void,
          run: (id) => {
            db.orm.delete(s.notes).where(eq(s.notes.id, id)).run();
          }
        }),
        retry: storeMutation({
          changes: ['notes'],
          input: Schema.Struct({ noteId: noteIdSchema, pendingTerminal: Schema.Boolean }),
          output: noteDeletionSchema,
          run: ({ noteId: id, pendingTerminal }) => {
            const previous = read(id);

            if (!previous) throw new StudyError('not_found', 'Deletion is unavailable');

            if (previous.status === 'failed' || (previous.status === 'pending' && pendingTerminal))
              db.orm
                .update(s.note_deletions)
                .set({ status: 'pending', error_kind: null, attempt: previous.attempt + 1 })
                .where(eq(s.note_deletions.note_id, id))
                .run();

            return read(id)!;
          }
        }),
        settle: storeMutation({
          changes: ['notes'],
          input: Schema.Struct({
            noteId: noteIdSchema,
            errorKind: Schema.NullOr(errorKindSchema),
            attempt: Schema.Int
          }),
          output: noteDeletionSchema,
          run: ({ noteId, errorKind, attempt }) => {
            const previous = read(noteId);

            if (!previous) throw new StudyError('not_found', 'Deletion is unavailable');

            if (previous.status === 'completed' || previous.attempt !== attempt) return previous;

            db.orm
              .update(s.note_deletions)
              .set({
                status: errorKind === null ? 'completed' : 'failed',
                error_kind: errorKind,
                completed_at: errorKind === null ? unixSeconds(clock) : null
              })
              .where(eq(s.note_deletions.note_id, noteId))
              .run();

            return read(noteId)!;
          }
        })
      }
    };
  }
});

/** Aggregate owned request identities, separate from deletion status queries. */
export const NoteDeletionOwnershipStore = defineStore({
  name: 'study/NoteDeletionOwnershipStore',
  entity: { singular: 'deletionOwnership', plural: 'deletionOwnerships' },
  make: ({ db }) => ({
    queries: {
      deletionOwnership: storeQuery({
        role: 'required',
        input: noteIdSchema,
        output: Schema.Struct({
          contextIds: Schema.Array(Schema.String),
          correlations: Schema.Array(Schema.String)
        }),
        run: (id) => {
          const contextIds = db.orm
            .select()
            .from(s.note_run_contexts)
            .where(
              sql`${s.note_run_contexts.note_id}=${id} OR EXISTS(SELECT 1 FROM json_each(${s.note_run_contexts.snapshot}, '$.additionalNoteIds') included WHERE CAST(included.value AS TEXT)=${String(id)})`
            )
            .all()
            .map((row) => row.request_id);
          const events = db.orm
            .select()
            .from(s.workflowEvents)
            .where(sql`json_extract(${s.workflowEvents.payload}, '$.noteId') = ${String(id)}`)
            .all();

          return {
            contextIds,
            correlations: [...new Set([...contextIds, ...events.map((row) => row.correlationId)])]
          };
        }
      })
    },
    mutations: {}
  })
});

/** Read the retained correlation set as one aggregate, not an unbounded page. */
export const NoteDeletionCorrelationStore = defineStore({
  name: 'study/NoteDeletionCorrelationStore',
  entity: { singular: 'deletionCorrelation', plural: 'deletionCorrelations' },
  make: ({ db }) => ({
    queries: {
      deletionCorrelation: storeQuery({
        role: 'required',
        input: noteIdSchema,
        output: Schema.Struct({ correlations: Schema.Array(Schema.String) }),
        run: (id) => ({
          correlations: db.orm
            .select()
            .from(s.note_deletion_correlations)
            .where(eq(s.note_deletion_correlations.note_id, id))
            .all()
            .map((row) => row.correlation_id)
        })
      })
    },
    mutations: {}
  })
});
