/**
 * @file Captured notes with independent library evidence, native note cleanup and complete
 * logical persistence marker scans over the controlled provider fixture.
 */
import type { NoteId, PageVersionId, pageTransformOutputSchema } from '@study/contracts';
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { decodeEvent, workflowStore } from '@study/server';
import type { test } from '@study/testing';
import { pollUntil } from '@study/testing/effect';
import { Effect, Schema } from 'effect';
import { Workflow } from 'effect/workflow';

import { Notes } from '#server/features/notes/index';
import {
  noteDeletionHandler,
  noteDeletionWorkflow
} from '#server/features/notes/workflows/deletion';
import { Pages } from '#server/features/pages/index';
import { workflowDefinitions } from '#server/runtime/workflows';
import { deletionDocument } from '#testing/material-deletion';
import type { PageTransformFixture } from '#testing/page-transform';
import { refreshTestExecution } from '#testing/workflow-admission';

type TestAssertion = Pick<test.server.Context, 'assert'>['assert'];

export async function setup(
  f: PageTransformFixture,
  assert: TestAssertion,
  marker: string,
  target = false,
  additionalInputVersionId?: PageVersionId
) {
  const notes = await f.use(Notes);
  const pages = await f.use(Pages);
  const note = await notes.createUntitledNote({});
  const other = await notes.createNote({ title: 'Keep other note' });
  const library = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Shared independent input',
    noteId: note.id,
    document: deletionDocument('Independent library evidence')
  });

  assert.ok(library.version);
  await notes.postMessage({ noteId: note.id, text: marker, requestReply: false });
  await notes.requestTitle({ noteId: note.id });
  await notes.postMessage({ noteId: other.id, text: 'Other note', requestReply: false });
  const versionIds = [library.version.id, additionalInputVersionId ?? []].flat();

  await notes.updateNoteSelection({
    noteId: note.id,
    expectedRevision: 0n,
    targets: versionIds.map((versionId) => ({
      input: { kind: 'page' as const, versionId },
      scope: { kind: 'document' as const }
    }))
  });

  if (additionalInputVersionId !== undefined) {
    const additional = await pages.version({ id: additionalInputVersionId });

    await pages.attach({ noteId: note.id, pageId: additional.pageId });
  }

  const capture = await notes.captureNoteContext({
    noteId: note.id,
    intentKey: 'delete-capture',
    instruction: marker + '-instruction',
    preferences: {}
  });
  const request = await notes.requestPageTransform({
    contextRequestId: capture.requestId,
    title: 'Generated result',
    operations: ['clarity'],
    ...(target ? { editTargetVersionId: library.version.id } : {})
  });
  const pending = await notes.requestReply({
    noteId: note.id,
    intentKey: 'private-reply-capture',
    instruction: marker + '-reply',
    preferences: {}
  });

  return {
    note,
    other,
    library: { ...library, version: library.version },
    capture,
    request,
    pending
  };
}

export function deletionEvent(f: PageTransformFixture, id: NoteId, assert: TestAssertion) {
  const row = f.context.db.orm
    .select()
    .from(s.workflowEvents)
    .where(eq(s.workflowEvents.type, 'NoteDeletionRequested'))
    .all()
    .at(-1);

  assert.ok(row);
  const event = decodeEvent(row.payload);

  assert.ok(event.type === 'NoteDeletionRequested');
  assert.strictEqual(event.noteId, id);

  return event;
}

export function cleanup(f: PageTransformFixture, id: NoteId, assert: TestAssertion) {
  const event = deletionEvent(f, id, assert);

  return f.executeWorkflow(noteDeletionWorkflow, noteDeletionHandler, `cleanup/${event.eventId}`, {
    event
  });
}

export function assertScrubbed(
  f: Pick<PageTransformFixture, 'context'>,
  assert: TestAssertion,
  marker: string,
  retainAuthoredMetadata = true
) {
  // Scan every logical application table, including full status, outbox and payload rows.
  // FTS shadow pages are physical index storage, not additional logical note records.
  const tables = f.context.db.orm.all<{ name: string }>(sql`
    SELECT name FROM sqlite_schema WHERE type='table'
    AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts_%'
    AND name != '__drizzle_migrations' ORDER BY name
  `);

  for (const table of tables) {
    const content = JSON.stringify(
      f.context.db.orm
        .all(sql.raw(`SELECT * FROM "${table.name.replaceAll('"', '""')}"`))
        .map((row) => {
          if (!retainAuthoredMetadata) return row;
          // Authored versions and requests intentionally retain their instructions; note cleanup
          // removes raw captures, not independent page generation metadata.

          if (table.name === 'page_versions') return { ...row, instruction: null };

          if (table.name === 'page_transform_requests')
            return {
              ...row,
              instruction: null,
              request:
                typeof row.request === 'string'
                  ? JSON.stringify({ ...JSON.parse(row.request), instruction: null })
                  : row.request
            };

          return row;
        }),
      (_, value) => (typeof value === 'bigint' ? String(value) : value)
    );

    assert.ok(!content.includes(marker), `Note capture remains in ${table.name}`);
  }
}

/** Keep exact historic annotations on independently published versions through cleanup. */
export async function annotateLibrary(
  f: PageTransformFixture,
  ids: readonly PageVersionId[],
  assert: TestAssertion
) {
  const pages = await f.use(Pages);

  for (const id of ids) {
    const version = await pages.version({ id });
    const block = version.document.blocks[0];

    assert.ok(block);
    const created = await pages.createAnnotation({
      target: {
        pageId: version.pageId,
        range: {
          versionId: id,
          snapshotId: version.snapshotId,
          blockId: block.id,
          start: 0,
          end: 1
        }
      },
      kind: 'note',
      note: 'Independent retained annotation'
    });

    assert.ok(created.outcome === 'saved');
  }
}

export async function libraryState(f: PageTransformFixture, ids: readonly PageVersionId[]) {
  const pages = await f.use(Pages);
  const results = [];

  for (const id of ids) {
    const version = await pages.version({ id });
    const annotations = await pages.annotations({
      pageId: version.pageId,
      includeDeleted: true,
      limit: 100
    });
    const histories = [];

    for (const annotation of annotations.items)
      histories.push(await pages.annotationHistory({ id: annotation.id, limit: 100 }));

    results.push({ version, citations: version.citations, annotations, histories });
  }

  return results;
}

export function awaitNativeStatus(
  f: Pick<PageTransformFixture, 'context'>,
  id: string,
  status: 'running' | 'suspended' | 'completed' | 'cancelled',
  definition?: Pick<
    Workflow.AnyWithProps,
    '_tag' | 'payloadSchema' | 'successSchema' | 'errorSchema'
  >
) {
  return pollUntil(
    Effect.gen(function* () {
      const row = workflowStore(f.context).execution(id);

      if (row)
        yield* refreshTestExecution(
          f.context,
          definition ??
            workflowDefinitions.find((definition) => definition._tag === row.workflow_tag) ??
            Workflow.make(row.workflow_tag, {
              payload: { id: Schema.String },
              success: Schema.Unknown,
              error: Schema.Unknown,
              idempotencyKey: ({ id }) => id
            }),
          id
        );

      return workflowStore(f.context).execution(id)?.status;
    }),
    (value) => value === status,
    { attempts: 100, interval: '5 millis', message: `Workflow did not reach ${status}` }
  ).pipe(Effect.asVoid);
}

export function validPageTransformOutput(text: string): typeof pageTransformOutputSchema.Type {
  return {
    blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] }],
    notes: [
      {
        kind: 'limit',
        explanation: 'Uses only the selected independent evidence',
        blockOrdinals: [0]
      }
    ]
  };
}
