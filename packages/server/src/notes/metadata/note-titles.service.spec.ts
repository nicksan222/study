import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database';
import { OutboxDispatcher } from '#core/outbox';
import { WorkflowControlService } from '#core/workflows';
import { note_deletions, note_reply_requests, workflow_instances, workflowEvents } from '#schema';

import { noteExcerpt } from '../context/support/excerpt.ts';
import { NoteBackupService } from '../library/note-backup.service.ts';
import { NotesService } from '../notes.service.ts';
import { NoteQuestionsService } from './note-questions.service.ts';
import { generatedTitle, NoteTitlesService } from './note-titles.service.ts';
import { SectionTitlesService } from './section-titles.service.ts';

const apps: TestApp[] = [];

async function open(model = new FakeModel()) {
  const app = await createTestApp({
    clock: new TestClock(1_000_000),
    configure: (builder) => overrideModels(builder, { tiny: model })
  });

  apps.push(app);

  return {
    app,
    model,
    notes: app.get(NotesService),
    database: app.get(DatabaseService),
    async settle(workflow: string) {
      await app.get(OutboxDispatcher).dispatch();
      const control = app.get(WorkflowControlService);
      const runs = await control.list({ workflow });

      await Promise.allSettled(runs.map((run) => control.result(run.id)));

      return runs.length;
    }
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const invalid = expect.objectContaining({ kind: 'invalid_input' });

describe('note authoring', () => {
  test('pages unfinished note work with matching execution timestamps', async () => {
    const { notes, database } = await open();
    const note = await notes.create({ title: 'Draft' });
    const createdAtMs = 1_000_000;
    const executions = ['older', 'newer'].map((id) => ({
      id,
      workflow: 'notes.title',
      version: 1,
      status: 'pending' as const,
      signal_cursor: 0,
      created_at: createdAtMs,
      updated_at: createdAtMs,
      input: JSON.stringify({
        event: { type: 'NoteTitleRequested', noteId: String(note.id), correlationId: id }
      })
    }));

    await database.transaction([], (tx) => tx.insert(workflow_instances).values(executions).run());

    const first = await notes.noteWork({ noteId: note.id, limit: 1 });

    expect(first.items.map((item) => item.execution.id)).toStrictEqual(['newer']);
    expect(first.next).toStrictEqual({ id: 'newer', createdAtMs: BigInt(createdAtMs) });
    const last = await notes.noteWork({ noteId: note.id, limit: 1, before: first.next! });

    expect(last.items.map((item) => item.execution.id)).toStrictEqual(['older']);
    expect(last.next).toBeNull();
  });

  test('generates a title for the captured history and skips stale requests', async () => {
    const { app, model, notes, settle } = await open();
    const note = await notes.create({ title: 'Draft' });

    await notes.postMessage({
      noteId: note.id,
      text: 'How do cells divide?',
      format: 'document',
      requestReply: false
    });
    const prompt = JSON.stringify({
      title: 'Draft',
      messages: [{ role: 'user', text: 'How do cells divide?' }]
    });
    const called = Promise.withResolvers<void>();
    const generation = Promise.withResolvers<string>();

    model.reply(() => {
      called.resolve();

      return generation.promise;
    });

    const request = await notes.requestTitle({ noteId: note.id });

    expect(request.noteId).toBe(note.id);
    await app.get(OutboxDispatcher).dispatch();

    try {
      await called.promise;
      expect(model.lastCall?.lastUserMessage).toBe(prompt);
      expect(await notes.noteWork({ noteId: note.id, limit: 10 })).toStrictEqual({
        items: [
          expect.objectContaining({
            kind: 'title',
            title: null,
            requestId: request.requestId,
            execution: expect.objectContaining({ workflow: 'notes.title', status: 'running' })
          })
        ],
        next: null
      });
    } finally {
      generation.resolve(' Cell Division ');
    }

    expect(await settle('notes.title')).toBe(1);
    expect((await notes.noteWork({ noteId: note.id, limit: 10 })).items).toStrictEqual([]);
    expect(await notes.get({ id: note.id })).toMatchObject({
      title: 'Cell Division',
      titleSource: 'generated'
    });

    await notes.requestTitle({ noteId: note.id });
    await notes.rename({ id: note.id, title: 'Mine' });
    expect(await settle('notes.title')).toBe(2);
    expect(await notes.get({ id: note.id })).toMatchObject({ title: 'Mine', titleSource: 'user' });
    await expect(
      notes.publishTitle({ requestId: request.requestId, title: 'Late' })
    ).rejects.toThrow(invalid);
    expect(model.calls).toHaveLength(1);
  });

  test('requests one automatic title per provisional revision', async () => {
    const { app, notes, database } = await open();
    const titles = app.get(NoteTitlesService);
    const note = await notes.createUntitledNote({});
    const named = await notes.create({ title: 'Named' });

    await notes.postMessage({ noteId: note.id, text: 'Photosynthesis', requestReply: false });
    await notes.postMessage({ noteId: named.id, text: 'Respiration', requestReply: false });
    await database.transaction(['notes'], (tx) => titles.scheduleAutomaticTitle(tx, named.id));
    await database.transaction(['notes'], (tx) => titles.scheduleAutomaticTitle(tx, note.id));
    await database.transaction(['notes'], (tx) => titles.scheduleAutomaticTitle(tx, note.id));

    const events = async () =>
      (
        await database.read((tx) =>
          tx
            .select()
            .from(workflowEvents)
            .where(eq(workflowEvents.type, 'NoteTitleRequested'))
            .all()
        )
      ).length;

    expect(await events()).toBe(1);
  });

  test.each([false, true])(
    'captures a title when creating a note with text (body: %s)',
    async (notebookBody) => {
      const { app, notes, database } = await open();
      const preferences = await app.client.settings.workspacePreferences({});
      const text = 'Cellular division starts with DNA replication.';

      await app.client.settings.saveWorkspacePreferences({ ...preferences, autoTitleNotes: true });
      const note = await notes.createUntitledNote({
        initialMessage: notebookBody ? { text, notebookBody: true } : { text }
      });
      const events = await database.read((tx) =>
        tx.select().from(workflowEvents).where(eq(workflowEvents.type, 'NoteTitleRequested')).all()
      );

      expect(events).toHaveLength(1);
      expect(await notes.titleSnapshot({ requestId: events[0]!.correlationId })).toMatchObject({
        noteId: note.id,
        messages: [{ role: 'user', text }]
      });
    }
  );

  test('rejects empty and oversized generated titles', () => {
    expect(generatedTitle('  Mitosis ')).toBe('Mitosis');
    expect(() => generatedTitle(' ')).toThrow(invalid);
    expect(() => generatedTitle('x'.repeat(201))).toThrow(invalid);
  });

  test('classifies a note once per version and respects manual classification', async () => {
    const model = new FakeModel((call) =>
      call.options.responseFormat?.type === 'json'
        ? { object: { kind: 'question' } }
        : 'Cell division'
    );
    const { app, notes, database, settle } = await open(model);
    const questions = app.get(NoteQuestionsService);
    const note = await notes.create({ title: 'Biology' });
    const message = await notes.postMessage({
      noteId: note.id,
      text: 'How do cells divide?',
      requestReply: false
    });

    await database.transaction(['notes'], (tx) => questions.scheduleQuestion(tx, message));
    await database.transaction(['notes'], (tx) => questions.scheduleQuestion(tx, message));
    expect(await settle('notes.question')).toBe(1);
    expect(await settle('notes.section-title')).toBe(1);
    expect((await notes.message({ id: message.id })).question).toMatchObject({
      kind: 'question',
      origin: 'automatic',
      versionId: message.activeVersionId
    });

    const version = { messageId: message.id, expectedActiveVersionId: message.activeVersionId! };

    expect(await notes.questionSnapshot(version)).toMatchObject({
      text: 'How do cells divide?',
      manual: false,
      kind: 'question',
      scheduled: true
    });
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      JSON.stringify({ text: 'How do cells divide?' }),
      JSON.stringify({ text: 'How do cells divide?' })
    ]);
  });

  test('names an untitled notebook section once', async () => {
    const model = new FakeModel((call) =>
      call.options.responseFormat?.type === 'json' ? { object: { kind: 'note' } } : ' Mitosis '
    );
    const { app, notes, database, settle } = await open(model);
    const sections = app.get(SectionTitlesService);
    const note = await notes.create({ title: 'Biology' });
    const message = await notes.postMessage({
      noteId: note.id,
      text: 'Mitosis splits one nucleus into two.',
      requestReply: false
    });
    const version = { messageId: message.id, expectedActiveVersionId: message.activeVersionId! };

    await database.transaction(['notes'], (tx) => sections.scheduleSectionTitle(tx, message));
    expect(await settle('notes.section-title')).toBe(1);
    expect(await settle('notes.question')).toBe(1);
    expect(await notes.sectionTitleSnapshot(version)).toMatchObject({
      title: 'Mitosis',
      requestEventIds: [`section-title/${message.id}/${message.activeVersionId}`]
    });

    await database.transaction(['notes'], (tx) => sections.scheduleSectionTitle(tx, message));
    expect((await notes.sectionTitleSnapshot(version)).requestEventIds).toHaveLength(1);
    await expect(notes.publishSectionTitle({ ...version, title: ' ' })).rejects.toThrow(invalid);
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      JSON.stringify({ text: 'Mitosis splits one nucleus into two.' }),
      JSON.stringify({ text: 'Mitosis splits one nucleus into two.' })
    ]);
  });

  test.each([
    { run: { status: 'running' }, activity: 'answering' },
    { run: { status: 'suspended', custom_status: null }, activity: 'answering' },
    { run: { status: 'suspended', custom_status: '"drafting"' }, activity: 'answering' },
    { run: { status: 'suspended', custom_status: '"auth"' }, activity: 'waiting' },
    { run: { status: 'suspended', custom_status: '"config"' }, activity: 'waiting' },
    { run: { status: 'suspended', custom_status: '"model_unavailable"' }, activity: 'waiting' },
    {
      run: { status: 'suspended', custom_status: '"auth"', cancel_requested: 1 },
      activity: 'answering'
    },
    { run: { status: 'completed' }, activity: 'idle' }
  ] as const)('summarizes a reply run $run as $activity', async ({ run, activity }) => {
    const { notes, database } = await open();
    const note = await notes.create({ title: 'Mitosis' });

    const question = await notes.postMessage({
      noteId: note.id,
      text: 'How do cells divide?',
      requestReply: false
    });

    await database.transaction([], async (tx) => {
      await tx
        .insert(note_reply_requests)
        .values({
          request_id: 'request',
          note_id: note.id,
          version_id: question.activeVersionId!,
          snapshot: '{}'
        })
        .run();
      await tx
        .insert(workflow_instances)
        .values({
          id: 'reply',
          workflow: 'notes.reply',
          version: 1,
          signal_cursor: 0,
          created_at: 1_000_000,
          updated_at: 1_000_000,
          input: JSON.stringify({
            event: { type: 'ReplyRequested', noteId: String(note.id), correlationId: 'request' }
          }),
          ...run
        })
        .run();
    });

    expect((await notes.noteSummaries()).items).toStrictEqual([
      expect.objectContaining({
        id: note.id,
        activity,
        running: activity === 'answering'
      })
    ]);
  });

  test('summarizes notes and validates backups', async () => {
    const { app, notes, database } = await open();
    const validator = app.get(NoteBackupService);
    const note = await notes.create({ title: 'Chemistry' });

    await notes.postMessage({
      noteId: note.id,
      text: '# Atoms\n\nMatter is **made** of atoms.',
      requestReply: false
    });
    expect((await notes.noteSummaries()).items).toStrictEqual([
      expect.objectContaining({
        id: note.id,
        generatedPageCount: 0n,
        activity: 'idle',
        excerpt: 'Matter is made of atoms.'
      })
    ]);
    expect(noteExcerpt('   ')).toBeNull();
    expect(noteExcerpt('&nbsp;\n\n<u>Atoms</u> cost \\$5 \\*each\\*<br>&#97;nd **x &lt; y**')).toBe(
      'Atoms cost $5 *each* and x < y'
    );
    const validate = async () => database.read((tx) => validator.validateBackup(tx));

    expect(await validate()).toBe(true);

    await notes.delete({ id: note.id });
    expect(await database.read((tx) => tx.select().from(note_deletions).all())).toHaveLength(1);
    await expect(validate()).rejects.toThrow(invalid);
  });
});
