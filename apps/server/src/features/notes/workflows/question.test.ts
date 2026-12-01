import { noteQuestionRequestedSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises durable question classifier recovery and publication ownership fences.   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks persisted event recovery and generation checkpoint replay.                      │
 * │ - Checks automatic answer opt out and obsolete version retirement.                       │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Tests use migrated SQLite and typed model fixtures with isolated real workflow           │
 * │ services.                                                                                │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { defaultAgentRules } from '@study/contracts';
import { workflowEvents } from '@study/db';
import { agentsLayer, normalizeError, WorkflowConfiguration, decodeEvent } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { questionAgent } from '#server/features/notes/agents/question';
import { Notes } from '#server/features/notes/index';
import { Settings } from '#server/features/settings/index';
import { workflowDefinitions, workflowTriggers } from '#server/runtime/workflows';
import { withTestAdmission } from '#testing/workflow-admission';
import { testWorkflowEngine } from '#testing/workflow-engine';

import { noteQuestionHandler, noteQuestionWorkflow } from './question.ts';

test.server.stable(
  'classifier resumes persisted events and checkpoints generation; opt-out and obsolete work are safe',
  async ({ feature, createAiMock, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    let calls = 0;
    using mock = createAiMock();
    const host = await feature(
      noteQuestionWorkflow.toLayer(noteQuestionHandler).pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            Notes.layer,
            Settings.layer,
            agentsLayer({
              model: (tier, call) => {
                expect(tier).toBe('tiny');

                calls++;

                return mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError));
              },
              language: 'english',
              rules: Effect.succeed(defaultAgentRules),
              searchSources: () => Effect.succeed([])
            }),
            Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('test') })
          )
        ),
        Layer.provideMerge(testWorkflowEngine)
      )
    );
    let notes = await host.use(Notes);
    let settings = await host.use(Settings);
    const reopen = async () => {
      await host.reopen();
      notes = await host.use(Notes);
      settings = await host.use(Settings);
    };
    const autoAnswer = async (autoAnswerQuestions: boolean) =>
      settings.saveWorkspacePreferences({
        ...(await settings.workspacePreferences()),
        autoAnswerQuestions
      });
    const make = async () => {
      const note = await notes.createNote({ title: 'Question' });

      return notes.postMessage({
        noteId: note.id,
        text: 'Why do stars shine?',
        requestReply: false
      });
    };
    const questionEvents = (id: Awaited<ReturnType<typeof make>>['id']) =>
      host.context.db.orm
        .select()
        .from(workflowEvents)
        .all()
        .map((e) => decodeEvent(e.payload))
        .filter((e) => e.type === 'NoteQuestionRequested' && e.messageId === id);
    const execute = (raw: unknown, id: string) => {
      const event = Schema.decodeUnknownSync(noteQuestionRequestedSchema)(raw);

      return host.run(
        withTestAdmission(
          host.context,
          noteQuestionWorkflow,
          id,
          { event },
          WorkflowEngine.WorkflowEngine.use((engine) =>
            engine.execute(noteQuestionWorkflow, { executionId: id, payload: { event } })
          )
        )
      );
    };

    expect(workflowDefinitions.some((d) => d.name === noteQuestionWorkflow.name)).toBe(true);
    expect(workflowTriggers.some((t) => t.event === 'NoteQuestionRequested')).toBe(true);
    const note = await make();
    const persisted = questionEvents(note.id)[0];

    assert.ok(persisted);
    await reopen();
    mock.next(questionAgent, {
      input: { text: 'Why do stars shine?' },
      output: { kind: 'question' }
    });
    await execute(questionEvents(note.id)[0], 'question-recovered');
    expect(calls).toBe(1);
    await execute(questionEvents(note.id)[0], 'question-recovered');
    expect(calls).toBe(1);
    const read = await notes.message(note.id);

    expect(read.question?.kind).toBe('question');
    expect(read.question?.answerMessageId).toBeUndefined();
    await autoAnswer(true);
    const optout = await make();

    const optoutPlan = mock.next(questionAgent, {
      input: { text: 'Why do stars shine?' },
      output: { kind: 'question' },
      hold: true
    });
    const optoutExecution = execute(questionEvents(optout.id)[0], 'question-optout');

    await optoutPlan.called;
    await autoAnswer(false);
    optoutPlan.release();
    await optoutExecution;
    expect((await notes.message(optout.id)).question?.answerMessageId).toBeUndefined();
    const stale = await make();

    await notes.editMessage({
      messageId: stale.id,
      expectedActiveVersionId: stale.activeVersionId!,
      text: 'A later revision'
    });
    const before = calls;

    await execute(questionEvents(stale.id)[0], 'question-stale');
    expect(calls).toBe(before);
    await autoAnswer(true);
    const manual = await make();

    await notes.setMessageKind({
      messageId: manual.id,
      expectedActiveVersionId: manual.activeVersionId!,
      kind: 'question'
    });
    const followup = questionEvents(manual.id).at(-1);

    assert.ok(followup);
    await reopen();
    const beforeManual = calls;

    await execute(followup, 'manual-question-recovered');
    expect(calls).toBe(beforeManual);
    const answered = await notes.message(manual.id);

    expect(answered.question?.answerMessageId).toBeDefined();
    await execute(followup, 'manual-question-recovered');
    expect((await notes.message(manual.id)).question?.answerMessageId).toBe(
      answered.question?.answerMessageId
    );
  }
);
