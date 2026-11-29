/** @file Exercises mixed-source extraction through real HTTP RPC and SQLite. */

import { test } from '@study/testing';
import { Effect } from 'effect';

test.server.stable(
  'failed extraction leaves same-note sibling sources and original bytes usable over HTTP',
  { timeout: 15000 },
  async ({ rpc: { call, runPromise }, pollUntil, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    await call('system.startWorkers', {});
    const inputs = [
      { name: 'duplicate.txt', bytes: new TextEncoder().encode('North bank evidence') },
      { name: 'unsupported.bin', bytes: new Uint8Array([0, 255, 1, 254, 2, 253]) },
      { name: 'duplicate.txt', bytes: new TextEncoder().encode('South bank evidence') }
    ];
    const sources = await Promise.all(
      inputs.map((input) => call('sources.createSource', { ...input, projectId: null }))
    );

    const note = await call('notes.createNote', { title: 'Mixed sources' });

    await call('notes.postMessage', {
      noteId: note.id,
      text: 'Original mixed lecture',
      sourceIds: sources.map((source) => source.id)
    });

    const { failed, north, south } = await runPromise(
      pollUntil(
        Effect.promise(async () => {
          const processing = await call('sources.sourceProcessing', { id: sources[1]!.id });
          const work = await call('workflows.executions', {
            correlationId: processing.requestId!,
            limit: 100
          });
          const failed = work.items.find((item) => item.workflow === 'source-ingestion/v1');
          const north = await call('sources.currentExtraction', { id: sources[0]!.id });
          const south = await call('sources.currentExtraction', { id: sources[2]!.id });

          return { failed, north, south };
        }),
        (value) => value.failed?.outcome === 'failure' && !!value.north && !!value.south,
        {
          attempts: 150,
          interval: '25 millis',
          message: 'Failed extraction and both successful siblings did not settle independently'
        }
      )
    );

    assert.ok(failed?.outcome === 'failure' && north && south);
    expect(failed.failureKind).toBe('unsupported');
    expect((await call('sources.sourceProcessing', { id: sources[1]!.id })).documentId).toBeNull();
    expect(north.document.blocks.map((block) => block.text)).toEqual(['North bank evidence']);
    expect(south.document.blocks.map((block) => block.text)).toEqual(['South bank evidence']);
    expect(north.sourceId).not.toBe(south.sourceId);

    for (const [index, source] of sources.entries()) {
      const retained = await call('sources.exportRevision', {
        sourceId: source.id,
        revision: 1n
      });

      expect(retained.bytes).toStrictEqual(inputs[index]!.bytes);
    }

    const messages = await call('notes.thread', { noteId: note.id, limit: 100 });
    const attachedIds = messages.items[0]?.parts.flatMap((part) =>
      part.sourceId === null ? [] : [part.sourceId]
    );

    expect(messages.items).toHaveLength(1);
    expect(attachedIds).toEqual(sources.map((source) => source.id));
  }
);
