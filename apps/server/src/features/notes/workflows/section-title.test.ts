import { StudyError } from '@study/contracts';
import { eq, workflow_configuration_waits } from '@study/db';
import { normalizeError, notifyConfigurationChanged } from '@study/server';
import type { agentsLayer } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { sectionTitleAgent } from '#server/features/notes/agents/section-title';
import { Notes } from '#server/features/notes/index';
import { noteSectionTitleRegistration } from '#server/features/notes/workflows/section-title';
import { Settings } from '#server/features/settings/index';
import { withTestPublication } from '#testing/publication';
import {
  configurationWait,
  eventFor,
  execute,
  makeCapture,
  services
} from '#testing/section-titles';

type Model = Parameters<typeof agentsLayer>[0]['model'];

/** Notes with the settings the section-title helpers read. */
const notesHost = async (feature: test.server.Context['feature']) => {
  const host = await feature(Layer.merge(Notes.layer, Settings.layer));

  return { ...host, notes: await host.use(Notes) };
};

test.server.stable.for([
  {
    language: 'english',
    text: 'Retrieving a memory strengthens it. Rereading only makes it familiar.',
    title: 'Retrieval practice'
  },
  {
    language: 'italian',
    text: 'Ripetere il recupero a distanza aiuta a ricordare più a lungo.',
    title: 'Recupero e spaziatura'
  }
] as const)(
  'the registered section-title workflow publishes a concise $language name and replays after reopening',
  async ({ language, text, title }, { feature, createAiMock, expect }) => {
    const host = await feature(Layer.merge(Notes.layer, Settings.layer));
    using mock = createAiMock();
    let calls = 0;
    const model: Model = (tier, call) => {
      expect(tier).toBe('tiny');
      calls++;

      return mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError));
    };
    const capture = await makeCapture(host.context, text);
    const event = eventFor(host.context, capture);

    mock.next(sectionTitleAgent, { input: { prompt: JSON.stringify({ text }) }, output: title });
    await execute(host.context, model, language, event, 'localized-title');
    await host.reopen();
    await execute(host.context, model, language, event, 'localized-title');
    const restored = await (await host.use(Notes)).message(capture.id);

    expect(restored.sectionTitle).toStrictEqual({ versionId: capture.activeVersionId, title });
    expect(restored.versions[0]?.text).toBe(text);
    expect(calls).toBe(1);
  }
);

test.server.stable(
  'section naming stays pending without provider setup and resumes the same request after configuration changes',
  async ({ feature, createAiMock, expect }) => {
    const { context, run } = await feature(Layer.empty);
    using mock = createAiMock();
    let revision = 'before-sign-in';
    let calls = 0;
    const text = 'Spreading practice over several days improves later recall.';
    const model: Model = (tier, call) => {
      calls++;

      return revision === 'before-sign-in'
        ? Effect.fail(new StudyError('auth', 'Provider setup is required'))
        : mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError));
    };
    const capture = await makeCapture(context, text);
    const event = eventFor(context, capture);
    const waiting = configurationWait(context, 'setup-title');

    mock.next(sectionTitleAgent, {
      input: { prompt: JSON.stringify({ text }) },
      output: 'Spacing effect'
    });
    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;
          const notes = yield* Notes;

          yield* engine.execute(noteSectionTitleRegistration.definition, {
            executionId: 'setup-title',
            payload: { event },
            discard: true
          });
          yield* Effect.promise(() => waiting);
          expect((yield* notes.message(capture.id)).sectionTitle).toBeUndefined();
          expect(
            context.db.orm
              .select()
              .from(workflow_configuration_waits)
              .where(eq(workflow_configuration_waits.execution_id, 'setup-title'))
              .get()?.reason
          ).toBe('auth');
          expect(calls).toBe(1);
          revision = 'signed-in';
          yield* notifyConfigurationChanged(context, engine, revision);
          yield* engine.execute(noteSectionTitleRegistration.definition, {
            executionId: 'setup-title',
            payload: { event }
          });
          expect((yield* notes.message(capture.id)).sectionTitle?.title).toBe('Spacing effect');
          expect(calls).toBe(2);
        }).pipe(Effect.provide(services(context, model, 'english', () => revision)))
      )
    );
  }
);

test.server.stable(
  'an in-flight section name cannot replace edited content and existing metadata bypasses model work',
  async ({ feature, createAiMock, expect }) => {
    const { context, run, notes } = await notesHost(feature);
    using mock = createAiMock();
    let calls = 0;
    const model: Model = (tier, call) => {
      calls++;

      return mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError));
    };
    const text = 'Self-testing reveals which concepts I cannot yet explain.';
    const capture = await makeCapture(context, text);
    const event = eventFor(context, capture);
    const plan = mock.next(sectionTitleAgent, {
      input: { prompt: JSON.stringify({ text }) },
      output: 'Active recall',
      hold: true
    });
    const execution = execute(context, model, 'english', event, 'edited-title');

    await plan.called;
    const edited = await notes.editMessage({
      messageId: capture.id,
      text: 'Compare explanations against the source.'
    });

    plan.release();
    await execution;
    expect((await notes.message(capture.id)).sectionTitle).toBeUndefined();
    await run(
      Notes.use((service) =>
        withTestPublication(
          context,
          service.publishSectionTitle({
            messageId: capture.id,
            expectedActiveVersionId: edited.activeVersionId!,
            title: 'Checking explanations'
          })
        )
      )
    );
    await execute(context, model, 'english', eventFor(context, edited), 'already-named');
    expect((await notes.message(capture.id)).sectionTitle?.title).toBe('Checking explanations');
    expect(calls).toBe(1);
  }
);

test.server.stable.for(['reactivate', 'unarchive'] as const)(
  'restoring a section after obsolete title work completes schedules one fresh request: %s',
  async (action, { feature, createAiMock, expect }) => {
    const { context, notes } = await notesHost(feature);
    using mock = createAiMock();
    const model: Model = (tier, call) =>
      mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError));
    const text = 'Explaining from memory reveals what I have not understood.';
    const capture = await makeCapture(context, text);
    const obsolete = eventFor(context, capture);
    const target = { kind: 'message' as const, id: capture.id };

    await (action === 'reactivate'
      ? notes.editMessage({ messageId: capture.id, text: 'Another version of the observation.' })
      : notes.setItemArchived({ noteId: capture.noteId, target, archived: true }));
    await execute(context, model, 'english', obsolete, 'obsolete-section-title');
    await (action === 'reactivate'
      ? notes.setActiveVersion({ messageId: capture.id, versionId: capture.activeVersionId! })
      : notes.setItemArchived({ noteId: capture.noteId, target, archived: false }));
    await notes.thread({ noteId: capture.noteId, limit: 30 });
    const followup = eventFor(context, capture);

    expect(followup.eventId).not.toBe(obsolete.eventId);
    expect(followup.correlationId).toBe(obsolete.correlationId);
    await notes.thread({ noteId: capture.noteId, limit: 30 });
    expect(eventFor(context, capture).eventId).toBe(followup.eventId);
    mock.next(sectionTitleAgent, {
      input: { prompt: JSON.stringify({ text }) },
      output: 'Explaining from memory'
    });
    await execute(context, model, 'english', followup, 'restored-section-title');
    expect((await notes.message(capture.id)).sectionTitle).toStrictEqual({
      versionId: capture.activeVersionId,
      title: 'Explaining from memory'
    });
  }
);
