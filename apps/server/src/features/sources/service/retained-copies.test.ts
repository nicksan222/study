/**
 * @file Independent authored source pins keep exact original bytes until explicit source
 * deletion, without affecting equal-hash bytes or raw recording PCM.
 */
import { createBlock } from '@study/contracts';
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { decodeEvent } from '@study/server';
import { test } from '@study/testing';

import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';
import { Recordings } from '#server/features/recordings/index';
import {
  recordingPostHandler,
  recordingPostWorkflow
} from '#server/features/recordings/workflows/index';
import { Sources } from '#server/features/sources/index';
import { deletionDocument } from '#testing/material-deletion';
import type { PageTransformFixture } from '#testing/page-transform';
import { pageTransformFixture } from '#testing/page-transform';

/** Publish a real recording Source while the note keeps its own audio. */
async function recordingSource(f: PageTransformFixture, assert: test.Assert) {
  const recordings = await f.use(Recordings);
  const note = await (await f.use(Notes)).createUntitledNote({});
  const recording = await recordings.createRecording(note.id);

  await recordings.appendRecording({ id: recording.id, samples: [-32768, 0, 32767] });
  const post = await recordings.postRecording({
    note: note.id,
    recording: recording.id,
    name: 'source-copy.wav'
  });
  const row = f.context.db.orm
    .select()
    .from(s.workflowEvents)
    .where(eq(s.workflowEvents.eventId, post.requestId))
    .get();

  assert.ok(row);
  const event = decodeEvent(row.payload);

  if (event.type !== 'RecordingPostRequested') throw new Error('Expected recording post event');

  await f.executeWorkflow(
    recordingPostWorkflow,
    recordingPostHandler,
    `recording-source-copy/${post.requestId}`,
    { event }
  );
  const snapshot = await recordings.recordingPostSnapshot({ requestId: post.requestId });

  assert.ok(snapshot.sourceId !== null);

  return snapshot.sourceId;
}

for (const kind of ['file', 'image', 'recording'] as const)
  test.server.stable(
    `independent ${kind} pins preserve exact exports until final source removal without affecting equal-hash bytes or raw PCM`,
    async ({ databases, assert: assertions, expect }) => {
      const assert: test.Assert = assertions;

      const f = await pageTransformFixture(databases);

      try {
        const recordingId = kind === 'recording' ? await recordingSource(f, assert) : null;
        const sources = await f.use(Sources);
        const docs = await f.use(Pages);
        const source =
          recordingId === null
            ? await sources.createSource({
                name: kind === 'image' ? 'copy.png' : 'copy.txt',
                bytes:
                  kind === 'image'
                    ? new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
                    : new TextEncoder().encode('SOURCE_COPY_PRIVATE_BYTES'),
                projectId: null
              })
            : await sources.source(recordingId);
        const original = await sources.exportRevision({ sourceId: source.id, revision: 1n });
        const unrelated = await sources.createSource({
          name: source.name,
          bytes: original.bytes,
          projectId: null
        });
        const create = (title: string) =>
          docs.create({
            createKey: crypto.randomUUID(),
            title,
            document:
              kind === 'image'
                ? {
                    ...deletionDocument('Image'),
                    blocks: [
                      createBlock({
                        type: 'image',
                        sourceId: source.id,
                        revision: 1,
                        alt: 'Shared image'
                      })
                    ]
                  }
                : deletionDocument('Independent source provenance'),
            inputs: [{ kind: 'source', sourceId: source.id, revision: 1n, snapshotId: null }],
            citations: []
          });
        const a = await create('First authored owner');
        const b = await create('Independent authored owner');

        assert.ok(a.version);
        assert.ok(b.version);
        const expected = await docs.exportVersion({ id: b.version.id });
        const preview = await docs.previewDeletion({ id: a.id });

        await docs.delete({ pageId: a.id, token: preview.token });
        await expect(docs.exportVersion({ id: a.version.id })).rejects.toMatchObject({
          kind: 'not_found'
        });
        const blocked = await sources.previewDeletion({ id: source.id });

        assert.ok(blocked.blockedBy.includes('exact_inputs'));
        await expect(sources.deleteSource({ id: source.id })).rejects.toMatchObject({
          kind: 'invalid_input'
        });
        expect(await sources.exportRevision({ sourceId: source.id, revision: 1n })).toStrictEqual(
          original
        );
        expect(await docs.exportVersion({ id: b.version.id })).toStrictEqual(expected);

        await f.reopen();

        for (const mutation of [
          sql`DELETE FROM source_snapshots WHERE source_id=${source.id}`,
          sql`DELETE FROM sources WHERE id=${source.id}`,
          sql`UPDATE source_snapshots SET bytes=x'00' WHERE source_id=${source.id}`
        ])
          assert.throws(() => f.context.db.orm.run(mutation));

        const pcm = f.context.db.orm.select().from(s.recording_chunks).all();
        const reopened = await f.use(Sources);
        const pages = await f.use(Pages);

        expect(await pages.exportVersion({ id: b.version.id })).toStrictEqual(expected);
        const removal = await pages.previewDeletion({ id: b.id });

        await pages.delete({ pageId: b.id, token: removal.token });
        expect((await reopened.previewDeletion({ id: source.id })).blockedBy).toStrictEqual([]);
        f.context.db.exec(
          "CREATE TRIGGER reject_source_event BEFORE INSERT ON workflow_events WHEN NEW.type='SourceDeleted' BEGIN SELECT RAISE(ABORT,'injected'); END"
        );
        await expect(reopened.deleteSource({ id: source.id })).rejects.toBeDefined();
        expect(await reopened.exportRevision({ sourceId: source.id, revision: 1n })).toStrictEqual(
          original
        );
        f.context.db.exec('DROP TRIGGER reject_source_event');
        await reopened.deleteSource({ id: source.id });
        await expect(
          reopened.exportRevision({ sourceId: source.id, revision: 1n })
        ).rejects.toMatchObject({ kind: 'not_found' });
        expect(
          (await reopened.exportRevision({ sourceId: unrelated.id, revision: 1n })).bytes
        ).toStrictEqual(original.bytes);
        await f.reopen();
        assert.strictEqual(
          f.context.db.orm
            .select()
            .from(s.source_blobs)
            .where(eq(s.source_blobs.source_id, source.id))
            .all().length,
          0
        );
        assert.strictEqual(
          f.context.db.orm
            .select()
            .from(s.source_snapshots)
            .where(eq(s.source_snapshots.source_id, source.id))
            .all().length,
          0
        );
        expect(f.context.db.orm.select().from(s.recording_chunks).all()).toStrictEqual(pcm);

        if (kind === 'recording') assert.ok(pcm.length);

        expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
      } finally {
        await f.close();
      }
    }
  );
