import { defaultAgentRules } from '@study/contracts';
import type { ChatMessage, noteSectionTitleRequestedSchema } from '@study/contracts';
import { eq, workflow_configuration_waits } from '@study/db';
import { agentsLayer, Database, WorkflowConfiguration, workflowEngineLayer } from '@study/server';
import type { ServerContext } from '@study/server';
import { Effect, Layer } from 'effect';

import { Notes } from '#server/features/notes/index';
import { noteSectionTitleRegistration } from '#server/features/notes/workflows/section-title';
import { Settings } from '#server/features/settings/index';
import { executeAdmitted } from '#testing/workflow-admission';
import { decodedEvents } from '#testing/workflow-engine';

type SectionEvent = typeof noteSectionTitleRequestedSchema.Type;

type Model = Parameters<typeof agentsLayer>[0]['model'];

function domain(context: ServerContext) {
  return Layer.merge(Notes.layer, Settings.layer).pipe(
    Layer.provideMerge(Layer.succeed(Database, { store: context }))
  );
}

export function services(
  context: ServerContext,
  model: Model,
  language: 'english' | 'italian',
  revision = () => 'configured'
) {
  return noteSectionTitleRegistration.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        domain(context),
        agentsLayer({
          model,
          language,
          rules: Effect.succeed(defaultAgentRules),
          searchSources: () => Effect.succeed([])
        }),
        Layer.succeed(WorkflowConfiguration, { revision: Effect.sync(revision) }),
        workflowEngineLayer(context)
      )
    )
  );
}

export function makeCapture(context: ServerContext, text: string) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const notes = yield* Notes;
      const note = yield* notes.createNote({ title: 'Lesson material' });

      return yield* notes.postMessage({ noteId: note.id, text, requestReply: false });
    }).pipe(Effect.provide(domain(context)))
  );
}

export function eventFor(context: ServerContext, message: ChatMessage) {
  const event = decodedEvents(context, 'NoteSectionTitleRequested').findLast(
    (row) => row.messageId === message.id && row.versionId === message.activeVersionId
  );

  if (!event)
    throw new Error('Missing committed section-title event');

  return event;
}

export function execute(
  context: ServerContext,
  model: Model,
  language: 'english' | 'italian',
  event: SectionEvent,
  executionId: string
) {
  return Effect.runPromise(
    Effect.scoped(
      executeAdmitted(noteSectionTitleRegistration.definition, executionId, { event }).pipe(
        Effect.provide(services(context, model, language))
      )
    )
  );
}

export function configurationWait(context: ServerContext, executionId: string) {
  return new Promise<void>((resolve) => {
    let unsubscribe = () => {};
    const observe = () => {
      if (
        !context.db.orm
          .select()
          .from(workflow_configuration_waits)
          .where(eq(workflow_configuration_waits.execution_id, executionId))
          .get()
      )
        return;

      unsubscribe();
      resolve();
    };

    unsubscribe = context.subscribe(observe);
    observe();
  });
}

export function titleEvents(context: ServerContext) {
  return decodedEvents(context, 'NoteSectionTitleRequested');
}
