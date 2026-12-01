import { workflowEvents, workflow_executions } from '@study/db';
import { decodeEvent } from '@study/server';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises persisted question classification and targeted answer request behavior.  │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks stale versions, manual overrides and concurrent answer deduplication.           │
 * │ - Checks explicit requests, version restoration and terminal retry recovery.             │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Tests use migrated temporary SQLite databases and public note service                    │
 * │ operations.                                                                              │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Layer } from 'effect';

import { Notes } from '#server/features/notes/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import { withTestPublication } from '#testing/publication';

type Publication = Parameters<typeof withTestPublication>[1];

/** Notes, settings and sources over one database, with guarded publication. */
async function questionsHost(feature: test.server.Context['feature'], autoAnswer = false) {
  const host = await feature(Layer.mergeAll(Notes.layer, Settings.layer, Sources.layer));
  const settings = await host.use(Settings);
  const events = () => host.context.db.orm.select().from(workflowEvents).all();

  if (autoAnswer)
    await settings.saveWorkspacePreferences({
      ...(await settings.workspacePreferences()),
      autoAnswerQuestions: true
    });

  return {
    host,
    notes: await host.use(Notes),
    settings,
    sources: await host.use(Sources),
    events,
    /** Run one publication through real guarded Workflow ownership. */
    publish: (action: (notes: typeof Notes.Service) => Publication) =>
      host.run(Notes.use((notes) => withTestPublication(host.context, action(notes))))
  };
}

/** Post one plain message and return it with its current-version input. */
async function posted(
  notes: Awaited<ReturnType<typeof questionsHost>>['notes'],
  noteId: Parameters<typeof notes.postMessage>[0]['noteId'],
  text: string
) {
  const message = await notes.postMessage({ noteId, text, requestReply: false });

  return {
    message,
    input: { messageId: message.id, expectedActiveVersionId: message.activeVersionId! }
  };
}

test.server.stable.for([1, 2] as const)(
  'marking a question starts one answer version and publishes question and answer in place in language %s',
  async (language, { feature, expect }) => {
    const { notes, settings, publish } = await questionsHost(feature);

    await settings.saveAppSettings({ ...(await settings.appSettings()), language });
    const note = await notes.createNote({ title: 'Question and answer' });
    const { message: original, input } = await posted(notes, note.id, 'Why does ice float?');
    const marked = await notes.setMessageKind({ ...input, kind: 'question' });

    expect(marked.versions).toHaveLength(2);
    expect(marked.question?.answerMessageId).toBe(original.id);
    const answer = await notes.answerQuestion(input);

    expect(answer.messageId).toBe(original.id);
    expect(answer.versionId).not.toBe(original.activeVersionId);
    expect(marked.versions.at(-1)).toMatchObject({
      id: answer.versionId,
      origin: 'answer',
      status: 'pending',
      basedOn: original.activeVersionId,
      text: ''
    });
    expect(await notes.answerQuestion(input)).toEqual(answer);
    const publication = {
      requestId: answer.requestId,
      text: 'Ice is less dense than liquid water.',
      citations: []
    };

    await publish((c) => c.publishReply(publication));
    await settings.saveAppSettings({
      ...(await settings.appSettings()),
      language: language === 1 ? 2 : 1
    });
    await publish((c) => c.publishReply(publication));
    const completed = await notes.message(original.id);

    expect(completed.activeVersionId).toBe(answer.versionId);
    expect(completed.versions.map((version) => version.text)).toStrictEqual([
      'Why does ice float?',
      language === 1
        ? '**Question**\n\nWhy does ice float?\n\n**Answer**\n\nIce is less dense than liquid water.'
        : '**Domanda**\n\nWhy does ice float?\n\n**Risposta**\n\nIce is less dense than liquid water.'
    ]);
    expect((await notes.thread({ noteId: note.id, limit: 30 })).items).toHaveLength(1);
    expect(await notes.answerQuestion(input)).toEqual(answer);
    await notes.setActiveVersion({ messageId: original.id, versionId: original.activeVersionId! });
    await notes.setActiveVersion({ messageId: original.id, versionId: answer.versionId });
    expect((await notes.message(original.id)).question?.answerVersionId).toBe(answer.versionId);
  }
);

test.server.stable(
  'abandoning an in-place answer preserves the question and permits a fresh answer',
  async ({ feature, expect }) => {
    const { notes, publish } = await questionsHost(feature);
    const note = await notes.createNote({ title: 'Recovery' });
    const { message, input } = await posted(notes, note.id, 'Why?');

    await notes.setMessageKind({ ...input, kind: 'question' });
    const answer = await notes.answerQuestion(input);

    await publish((c) => c.abandonReply(answer));
    const restored = await notes.message(message.id);

    expect(restored.versions).toHaveLength(1);
    expect(restored.activeVersionId).toBe(message.activeVersionId);
    expect(restored.question?.answerVersionId).toBeUndefined();
    const retried = await notes.answerQuestion(input);

    expect(retried.messageId).toBe(message.id);
    expect(retried.requestId).not.toBe(answer.requestId);
    expect((await notes.message(message.id)).versions).toHaveLength(2);
  }
);

test.server.stable(
  'question answers capture their exact target and deduplicate per version',
  async ({ feature, expect }) => {
    const { host, notes } = await questionsHost(feature);
    const note = await notes.createNote({ title: 'Questions' });
    const { message: question, input } = await posted(notes, note.id, 'Why does ice float?');

    await notes.setMessageKind({ ...input, kind: 'question' });
    const { message: later } = await posted(notes, note.id, 'Later unrelated note');
    const answer = await notes.answerQuestion(input);

    expect(await notes.answerQuestion(input)).toEqual(answer);
    expect(answer.messageId).toBe(question.id);
    const snapshot = await notes.replySnapshot({ requestId: answer.requestId });

    expect(snapshot.messages.at(-1)?.messageId).toBe(question.id);
    expect(snapshot.messages.some((m) => m.messageId === later.id)).toBe(false);
    host.context.db.orm
      .insert(workflow_executions)
      .values({
        execution_id: 'cancelled-answer',
        workflow_tag: 'conversation-reply',
        version: 1,
        payload: JSON.stringify({ event: { correlationId: answer.requestId } }),
        status: 'cancelled',
        created_at: 1n,
        updated_at: 1n
      })
      .run();
    const retried = await notes.answerQuestion(input);

    expect(retried.requestId).not.toBe(answer.requestId);
    expect(retried.messageId).toBe(question.id);
    expect((await notes.message(question.id)).question?.answerRequestId).toBe(retried.requestId);
    expect(await notes.answerQuestion(input)).toEqual(retried);
    const edited = await notes.editMessage({ ...input, text: 'Why does wood float?' });

    expect(edited.question?.origin).toBe('manual');
    expect(edited.question?.versionId).toBe(edited.activeVersionId);
    await expect(notes.answerQuestion(input)).rejects.toBeDefined();
  }
);

test.server.stable(
  'classification persists, fences stale work and preserves manual overrides',
  async ({ feature, expect }) => {
    const { host, notes, settings, publish, events } = await questionsHost(feature);

    expect((await settings.workspacePreferences()).autoAnswerQuestions).toBe(false);
    const note = await notes.createNote({ title: 'Classification' });
    const { message, input } = await posted(notes, note.id, 'I wonder how gravity works');
    const classify = (target: typeof input) =>
      publish((c) => c.publishQuestion({ ...target, kind: 'question' }));

    await classify(input);
    expect((await notes.message(message.id)).question).toEqual({
      kind: 'question',
      origin: 'automatic',
      versionId: message.activeVersionId,
      answerMessageId: undefined,
      answerArchived: false
    });
    const selectedAgain = await notes.setActiveVersion({
      messageId: message.id,
      versionId: message.activeVersionId!
    });

    expect(selectedAgain.question?.kind).toBe('question');
    const edited = await notes.editMessage({ ...input, text: 'A statement' });

    expect(edited.question).toBeUndefined();
    const beforeRestore = events().length;

    await notes.setActiveVersion({ messageId: message.id, versionId: message.activeVersionId! });
    expect(events()).toHaveLength(beforeRestore + 1);
    await classify(input);
    expect((await notes.message(message.id)).question?.kind).toBe('question');
    await notes.setActiveVersion({ messageId: message.id, versionId: edited.activeVersionId! });
    await expect(classify(input)).rejects.toBeDefined();
    const next = { messageId: message.id, expectedActiveVersionId: edited.activeVersionId! };

    await notes.setMessageKind({ ...next, kind: 'note' });
    await classify(next);
    expect((await notes.message(message.id)).question?.kind).toBe('note');
    await notes.setItemArchived({
      noteId: note.id,
      target: { kind: 'message', id: message.id },
      archived: true
    });
    await expect(notes.answerQuestion(next)).rejects.toBeDefined();
    await expect(notes.questionSnapshot(next)).rejects.toBeDefined();
    await host.reopen();
    expect((await (await host.use(Notes)).message(message.id)).question?.origin).toBe('manual');
  }
);

test.server.stable(
  'automatic and manual answers share one durable receipt; archive and override fence generation',
  async ({ feature, expect }) => {
    const { notes, publish } = await questionsHost(feature, true);
    const note = await notes.createNote({ title: 'Automatic' });
    const { message, input } = await posted(notes, note.id, 'Explain buoyancy');

    await publish((c) => c.publishQuestion({ ...input, kind: 'question' }));
    const answers = await Promise.all([notes.answerQuestion(input), notes.answerQuestion(input)]);

    expect(answers[0]).toEqual(answers[1]);
    expect((await notes.message(message.id)).question?.answerMessageId).toBe(answers[0].messageId);
    const another = await posted(notes, note.id, 'Why do boats float?');

    await publish((c) => c.publishQuestion({ ...another.input, kind: 'question' }));
    expect((await notes.message(another.message.id)).question?.answerMessageId).toBeDefined();
    expect((await notes.message(message.id)).question?.answerMessageId).toBe(answers[0].messageId);
    await notes.setMessageKind({ ...input, kind: 'note' });
    await expect(notes.replySnapshot({ requestId: answers[0].requestId })).rejects.toBeDefined();
    const document = await notes.postMessage({
      noteId: note.id,
      text: 'Why?',
      format: 'document',
      requestReply: false
    });

    await expect(
      notes.questionSnapshot({
        messageId: document.id,
        expectedActiveVersionId: document.activeVersionId!
      })
    ).rejects.toBeDefined();
    await notes.deleteMessage(message.id);
    await expect(notes.questionSnapshot(input)).rejects.toBeDefined();
  }
);

test.server.stable(
  'explicit Ask and requested replies are reused by automatic answering',
  async ({ feature, expect }) => {
    const { notes, publish, events } = await questionsHost(feature, true);
    const answersWith = async (input: Parameters<typeof notes.answerQuestion>[0]) => {
      await publish((c) => c.publishQuestion({ ...input, kind: 'question' }));

      return (await notes.answerQuestion(input)).requestId;
    };
    const note = await notes.createNote({ title: 'Explicit' });
    const asked = await notes.ask({
      noteId: note.id,
      intentKey: 'explicit-ask',
      expectedSelectionRevision: 0n,
      text: 'Why does ice float?'
    });

    await notes.replySnapshot({ requestId: asked.requestId });
    expect(
      await answersWith({
        messageId: asked.userMessageId,
        expectedActiveVersionId: asked.userVersionId
      })
    ).toBe(asked.requestId);
    const secondNote = await notes.createNote({ title: 'Requested' });
    const requested = await notes.postMessage({
      noteId: secondNote.id,
      text: 'Why is the sky blue?',
      requestReply: true
    });
    const latest = events()
      .map((e) => decodeEvent(e.payload))
      .filter((e) => e.type === 'NoteGenerationRequested')
      .at(-1)!;

    if (latest.type !== 'NoteGenerationRequested') throw Error('missing generation');

    await notes.replySnapshot({ requestId: latest.requestId });
    expect(
      await answersWith({
        messageId: requested.id,
        expectedActiveVersionId: requested.activeVersionId!
      })
    ).toBe(latest.requestId);
    const thirdNote = await notes.createNote({ title: 'Separate request' });
    const saved = await posted(notes, thirdNote.id, 'Why is water wet?');
    const direct = await notes.requestReply({ noteId: thirdNote.id });

    expect(await answersWith(saved.input)).toBe(direct.requestId);
  }
);

test.server.stable(
  'empty attachment captures and inactive-version deletion do not schedule classification',
  async ({ feature, expect }) => {
    const { notes, sources, publish, events } = await questionsHost(feature);
    const note = await notes.createNote({ title: 'Scheduling' });
    const source = await sources.createSource({
      name: 'Notes.txt',
      bytes: new TextEncoder().encode('Material'),
      projectId: null
    });

    await notes.postMessage({
      noteId: note.id,
      text: '  ',
      sourceIds: [source.id],
      requestReply: false
    });
    expect(events().filter((e) => e.type === 'NoteQuestionRequested')).toHaveLength(0);
    const { message: first } = await posted(notes, note.id, 'First note');
    const edited = await notes.editMessage({ messageId: first.id, text: 'Why does this happen?' });
    const input = { messageId: first.id, expectedActiveVersionId: edited.activeVersionId! };

    await publish((c) => c.publishQuestion({ ...input, kind: 'question' }));
    const before = events().length;
    const remaining = await notes.deleteMessageVersion({
      messageId: first.id,
      versionId: first.activeVersionId!
    });

    expect(remaining.question?.kind).toBe('question');
    expect(events()).toHaveLength(before);
  }
);

test.server.stable(
  'deleting a question cascades its pending answer and fences late publication',
  async ({ feature, expect }) => {
    const { notes, publish } = await questionsHost(feature);
    const note = await notes.createNote({ title: 'Deletion' });
    const { message: question, input } = await posted(notes, note.id, 'Why does ice float?');

    await notes.setMessageKind({ ...input, kind: 'question' });
    const answer = await notes.answerQuestion(input);

    await notes.replySnapshot({ requestId: answer.requestId });
    await notes.deleteMessage(question.id);
    await expect(notes.message(answer.messageId)).rejects.toBeDefined();
    await expect(notes.replySnapshot({ requestId: answer.requestId })).rejects.toBeDefined();
    await expect(
      publish((c) =>
        c.publishReply({ requestId: answer.requestId, text: 'Late answer', citations: [] })
      )
    ).rejects.toBeDefined();
    expect((await notes.thread({ noteId: note.id, limit: 30 })).items).toHaveLength(0);
  }
);

test.server.stable(
  'unavailable evidence preserves automatic classification and rejects a manual answer atomically',
  async ({ feature, expect }) => {
    const { notes, sources, publish } = await questionsHost(feature, true);
    const note = await notes.createNote({ title: 'Unavailable context' });
    const withDeletedEvidence = async () => {
      const source = await sources.createSource({
        name: 'Evidence.txt',
        bytes: new TextEncoder().encode('Evidence'),
        projectId: null
      });
      const message = await notes.postMessage({
        noteId: note.id,
        text: 'What does the evidence show?',
        sourceIds: [source.id],
        requestReply: false
      });

      await sources.deleteSource({ id: source.id });

      return {
        message,
        input: { messageId: message.id, expectedActiveVersionId: message.activeVersionId! }
      };
    };
    const automatic = await withDeletedEvidence();

    await expect(
      publish((c) => c.publishQuestion({ ...automatic.input, kind: 'question' }))
    ).rejects.toBeDefined();
    expect((await notes.message(automatic.message.id)).question).toMatchObject({
      kind: 'question',
      origin: 'automatic'
    });
    const manual = await withDeletedEvidence();

    await expect(notes.setMessageKind({ ...manual.input, kind: 'question' })).rejects.toBeDefined();
    const unchanged = await notes.message(manual.message.id);

    expect(unchanged.question).toBeUndefined();
    expect(unchanged.versions).toHaveLength(1);
  }
);
