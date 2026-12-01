/** @file Runs title generation as a resumable workflow and records its result through the note service. */

import { failureSchema, StudyError } from '@study/contracts';
import { noteTitleRequestedSchema } from '@study/contracts';
import { publishTitleInputSchema, titleRequestSchema } from '@study/contracts';
import { agentGeneration, defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { titleAgent } from '#server/features/notes/agents/title';
import { Notes } from '#server/features/notes/service/index';

export const noteTitleWorkflow = defineWorkflow({
  name: 'conversation-title',
  version: 1,
  payload: Schema.Struct({ event: noteTitleRequestedSchema }),
  success: titleRequestSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

const snapshotJson = (value: unknown) =>
  JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item));

export const noteTitleRegistration = defineWorkflowHandler(noteTitleWorkflow, {
  uses: { notes: Notes, titles: agentGeneration(titleAgent) },
  execute: async ({ step, publish }, { event }) => {
    const publication = await step(
      { name: 'generate-title', success: publishTitleInputSchema, retry: 'resumable' },
      async ({ notes, titles }) => {
        const request = { requestId: event.requestId, eventId: event.eventId };
        const snapshot = await notes.titleSnapshot(request);

        if (
          snapshot.noteId !== event.noteId ||
          snapshot.contextRevision !== event.contextRevision ||
          snapshot.title !== event.title ||
          snapshot.titleSource !== event.titleSource ||
          snapshotJson(snapshot.messages) !== snapshotJson(event.messages)
        )
          throw new StudyError('invalid_input', 'Title event identity mismatch');

        const output = await titles.generate(
          {
            prompt: JSON.stringify({
              title: snapshot.title,
              messages: snapshot.messages.map(({ role, text }) => ({ role, text }))
            })
          },
          { maxRetries: 0, preflight: () => notes.titleSnapshot(request) }
        );
        const title = output.trim();

        if (!title || [...title].length > 200)
          throw new StudyError('invalid_input', 'invalid generated title');

        return { requestId: event.requestId, title };
      }
    );

    return publish({ name: 'publish-title', success: titleRequestSchema }, ({ notes }) =>
      notes.publishTitle(publication)
    );
  },
  triggers: [
    {
      subscription: 'conversation-title',
      event: 'NoteTitleRequested',
      emits: []
    }
  ]
});

export const { handler: noteTitleHandler } = noteTitleRegistration;
