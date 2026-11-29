/** @file Verifies that combined note capture retains evidence and retires deleted inputs. */

import { sql } from '@study/db';
import { test } from '@study/testing';

import { deletionDocument } from '#testing/material-deletion';

test.server.stable(
  'combined capture pins selected notes and shared sources, replays exactly and retires on source-note deletion',
  async ({ rpc, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const first = await rpc.call('notes.createNote', { title: 'First' });
    const second = await rpc.call('notes.createNote', { title: 'Second' });
    const other = await rpc.call('notes.createNote', { title: 'Unselected' });
    const material = await rpc.call('pages.create', {
      title: 'Shared',
      inputs: [],
      citations: [],
      createKey: crypto.randomUUID(),
      document: { ...deletionDocument('Shared evidence') }
    });
    const structuredContent = deletionDocument('Retained structure');
    const structured = await rpc.call('pages.create', {
      title: 'Structured source',
      inputs: [],
      citations: [],
      createKey: crypto.randomUUID(),
      document: { ...structuredContent }
    });

    for (const note of [first, second]) {
      await rpc.call('pages.attach', { noteId: note.id, pageId: material.id });
      await rpc.call('pages.attach', { noteId: note.id, pageId: structured.id });
      await rpc.call('notes.postMessage', {
        noteId: note.id,
        text: note.title!
      });
      await rpc.call('notes.updateNoteSelection', {
        noteId: note.id,
        expectedRevision: 0n,
        targets: [
          {
            input: { kind: 'page', versionId: material.version!.id },
            scope: { kind: 'document' }
          },
          {
            input: { kind: 'page', versionId: structured.version!.id },
            scope: { kind: 'blocks', blockIds: [structuredContent.blocks[0]!.id] }
          }
        ]
      });
    }

    await rpc.call('notes.postMessage', {
      noteId: other.id,
      text: 'Do not include'
    });
    const intent = {
      noteId: first.id,
      additionalNoteIds: [second.id],
      intentKey: 'combine',
      instruction: 'Synthesize a cohesive document',
      preferences: {}
    };
    const capture = await rpc.call('notes.captureNoteContext', intent);

    expect(capture.messages.map((item) => item.text)).toStrictEqual(['First', 'Second']);
    assert.strictEqual(capture.inputs.length, 2);
    assert.ok(capture.inputs[1]!.scope.kind === 'document');
    expect(capture.inputs[1]!.excerpts[0]!.content).toStrictEqual(
      structuredContent.blocks[0]!.content
    );
    expect(capture.inputs[0]!.input).toStrictEqual({
      kind: 'page',
      versionId: material.version!.id
    });
    const generation = await rpc.call('pages.requestTransform', {
      contextRequestId: capture.requestId,
      title: 'Combined',
      operations: ['combine', 'structure']
    });

    await rpc.call('notes.postMessage', { noteId: second.id, text: 'Later' });
    expect(await rpc.call('notes.captureNoteContext', intent)).toStrictEqual(capture);
    await expect(
      rpc.call('notes.captureNoteContext', {
        ...intent,
        additionalNoteIds: [other.id]
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    await expect(
      rpc.call('notes.captureNoteContext', {
        ...intent,
        intentKey: 'duplicate',
        additionalNoteIds: [first.id]
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const large = await rpc.call('notes.createNote', { title: 'Large context' });

    for (let index = 0; index < 2; index++)
      await rpc.call('notes.postMessage', {
        noteId: large.id,
        text: 'x'.repeat(100000)
      });

    await expect(
      rpc.call('notes.captureNoteContext', {
        ...intent,
        intentKey: 'oversized',
        additionalNoteIds: [large.id]
      })
    ).rejects.toMatchObject({ kind: 'not_enough' });
    const sourceOnly = await rpc.call('notes.createNote', {
      title: 'Sources only'
    });

    await rpc.call('notes.updateNoteSelection', {
      noteId: sourceOnly.id,
      expectedRevision: 0n,
      targets: [
        {
          input: { kind: 'page', versionId: material.version!.id },
          scope: { kind: 'document' }
        }
      ]
    });
    await rpc.call('notes.deleteNote', { id: sourceOnly.id });
    await expect(
      rpc.call('notes.captureNoteContext', {
        ...intent,
        intentKey: 'deleted-source-only',
        additionalNoteIds: [sourceOnly.id]
      })
    ).rejects.toMatchObject({ kind: 'not_found' });
    await rpc.call('notes.deleteNote', { id: second.id });
    assert.strictEqual(
      rpc.app.store.db.orm.get(
        sql`SELECT 1 FROM note_run_contexts WHERE request_id=${capture.requestId}`
      ),
      undefined
    );
    assert.strictEqual(
      rpc.app.store.db.orm.get(
        sql`SELECT 1 FROM note_context_pages WHERE request_id=${capture.requestId}`
      ),
      undefined
    );
    assert.ok(
      rpc.app.store.db.orm.get(
        sql`SELECT 1 FROM note_retired_intents WHERE request_id=${capture.requestId}`
      )
    );
    assert.ok((await rpc.call('pages.transform', { requestId: generation.id })).cancelled === true);

    await expect(
      rpc.call('notes.noteContext', { requestId: capture.requestId })
    ).rejects.toMatchObject({ kind: 'not_found' });
    await expect(
      rpc.call('pages.retryTransform', {
        requestId: generation.id,
        retryId: 'after-deletion'
      })
    ).rejects.toMatchObject({ kind: 'not_found' });
  }
);
