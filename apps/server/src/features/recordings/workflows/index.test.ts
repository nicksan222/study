import { eq, sql } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises recording publication workflows across note and source features          │
 * │ using real workflow and database layers.                                                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises exercises recording publication workflows across note and source             │
 * │   features using real workflow and database layers..                                     │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import * as tables from '@study/db';
import { decodeEvent } from '@study/server';
import { test } from '@study/testing';
import { Layer } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { Notes } from '#server/features/notes/index';
import { Projects } from '#server/features/projects/index';
import { Recordings } from '#server/features/recordings/service/index';
import { Sources } from '#server/features/sources/index';
import { admitTestExecution } from '#testing/workflow-admission';
import { testWorkflowEngine } from '#testing/workflow-engine';

import { recordingPostHandler, recordingPostWorkflow } from './index.ts';

const services = recordingPostWorkflow
  .toLayer(recordingPostHandler)
  .pipe(
    Layer.provideMerge(
      Layer.mergeAll(Projects.layer, Notes.layer, Sources.layer, Recordings.layer)
    ),
    Layer.provideMerge(testWorkflowEngine)
  );

for (const deleteCommittedMessage of [false, true])
  test.server.stable(
    `same-version recording replay after reopen preserves ${deleteCommittedMessage ? 'deleted' : 'retained'} messages`,
    async ({ feature, assert: assertions, expect }) => {
      const assert: test.Assert = assertions;
      const host = await feature(services);
      const orm = () => host.context.db.orm;
      const invalid = { kind: 'invalid_input' };
      let projects = await host.use(Projects);
      let notes = await host.use(Notes);
      let recordings = await host.use(Recordings);
      const project = await projects.createProject({ name: 'Audio' });
      const note = await notes.createNote({ project: project.id, title: 'Recording' });
      const other = await notes.createNote({ project: project.id, title: 'Other' });
      const recording = await recordings.createRecording(note.id);

      await recordings.appendRecording({ id: recording.id, samples: [-32768, 0, 32767] });
      assert.strictEqual((await recordings.recording(recording.id)).samples, 3n);
      await expect(
        recordings.postRecording({ note: other.id, recording: recording.id, name: 'wrong.wav' })
      ).rejects.toMatchObject(invalid);
      orm().run(
        sql`CREATE TRIGGER fail_recording_event BEFORE INSERT ON workflow_events WHEN NEW.type='RecordingPostRequested' BEGIN SELECT RAISE(ABORT,'unavailable'); END`
      );
      await expect(
        recordings.postRecording({ note: note.id, recording: recording.id, name: 'lecture.wav' })
      ).rejects.toBeDefined();
      assert.strictEqual(orm().select().from(tables.recording_posts).all().length, 0);
      orm().run(sql`DROP TRIGGER fail_recording_event`);
      const input = { note: note.id, recording: recording.id, name: 'lecture.wav' };
      const post = await recordings.postRecording(input);

      expect(await recordings.postRecording(input)).toStrictEqual(post);
      await expect(
        recordings.appendRecording({ id: recording.id, samples: [1] })
      ).rejects.toMatchObject(invalid);
      await expect(recordings.deleteRecording(recording.id)).rejects.toMatchObject(invalid);
      assert.strictEqual(orm().select().from(tables.recording_posts).all().length, 1);

      for (const mutation of [
        sql`UPDATE recording_chunks SET pcm=x'0100' WHERE recording_id=${recording.id}`,
        sql`UPDATE recordings SET note_id=${other.id} WHERE id=${recording.id}`,
        sql`UPDATE recording_posts SET name='changed.wav' WHERE recording_id=${recording.id}`
      ])
        assert.throws(() => orm().run(mutation));

      const event = decodeEvent(orm().select().from(tables.workflowEvents).all().at(-1)!.payload);

      assert.ok(event.type === 'RecordingPostRequested', 'unexpected event');

      const execute = () => {
        admitTestExecution(host.context, recordingPostWorkflow, event.requestId, { event });

        return host.run(
          WorkflowEngine.WorkflowEngine.use((engine) =>
            engine.execute(recordingPostWorkflow, {
              executionId: event.requestId,
              payload: { event }
            })
          )
        );
      };
      const committedResult = await execute();

      assert.strictEqual(orm().select().from(tables.source_recording_imports).all().length, 1);
      assert.strictEqual(orm().select().from(tables.note_recording_posts).all().length, 1);

      if (deleteCommittedMessage)
        await notes.deleteMessage(
          orm().select().from(tables.note_recording_posts).all()[0]!.message_id
        );

      await host.reopen();
      projects = await host.use(Projects);
      notes = await host.use(Notes);
      recordings = await host.use(Recordings);
      const result = await execute();

      expect(result).toStrictEqual(committedResult);
      assert.ok(result.messageId);
      assert.ok(result.sourceId);
      expect(await execute()).toStrictEqual(result);
      assert.strictEqual(orm().select().from(tables.sources).all().length, 1);
      const caused = orm()
        .select()
        .from(tables.workflowEvents)
        .all()
        .map((row) => decodeEvent(row.payload))
        .find((item) => item.type === 'SourceProcessingRequested');

      const retainedMessages = deleteCommittedMessage ? 0 : 1;

      expect(caused).toMatchObject({
        causationId: event.eventId,
        correlationId: event.correlationId,
        depth: 1
      });
      assert.strictEqual(orm().select().from(tables.messages).all().length, retainedMessages);
      const blob = orm().select().from(tables.source_blobs).all()[0]!;

      expect([...blob.bytes.subarray(44)]).toStrictEqual([0, 128, 0, 0, 255, 127]);
      assert.throws(() =>
        orm().run(sql`UPDATE source_blobs SET bytes=x'0100' WHERE source_id=${result.sourceId}`)
      );
      assert.throws(() =>
        orm().run(sql`DELETE FROM source_blobs WHERE source_id=${result.sourceId}`)
      );
      expect(await recordings.recordingPost({ requestId: result.requestId })).toStrictEqual(result);
      assert.strictEqual((await recordings.recordings({ limit: 10 })).items.length, 0);
      const mergeKeepsPostedRecording = async (recordedIn: unknown) => {
        assert.strictEqual(recordedIn, result.sourceId);
        const partner = await notes.createNote({ title: 'Merge partner' });
        const merged = await notes.mergeNotes({
          noteIds: [note.id, partner.id],
          intentKey: 'recording-merge'
        });
        const copied = orm()
          .select()
          .from(tables.recordings)
          .where(eq(tables.recordings.note_id, merged.id))
          .get()!;

        expect(copied.id).not.toBe(post.recordingId);
        expect((await recordings.recording(copied.id)).samples).toBe(3n);
        expect((await recordings.recordings({ limit: 100 })).items).toHaveLength(0);
        await expect(
          recordings.appendRecording({ id: copied.id, samples: [1] })
        ).rejects.toMatchObject(invalid);
        await expect(recordings.deleteRecording(copied.id)).rejects.toMatchObject(invalid);
        await expect(
          recordings.postRecording({ note: merged.id, recording: copied.id, name: 'duplicate.wav' })
        ).rejects.toMatchObject(invalid);
        expect((await notes.thread({ noteId: merged.id, limit: 100 })).items[0]?.recordedIn).toBe(
          result.sourceId
        );
      };

      const messages = await notes.thread({ noteId: note.id, limit: 10 });

      assert.strictEqual(messages.items.length, retainedMessages);

      if (!deleteCommittedMessage) await mergeKeepsPostedRecording(messages.items[0]?.recordedIn);

      await projects.deleteProject({ id: project.id });
      assert.strictEqual(orm().select().from(tables.recording_posts).all().length, 1);
      assert.strictEqual(orm().select().from(tables.note_recording_posts).all().length, 1);
      assert.strictEqual(orm().select().from(tables.source_recording_imports).all().length, 1);
    }
  );
