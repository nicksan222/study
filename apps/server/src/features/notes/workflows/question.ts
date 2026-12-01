/** @file Runs question detection through durable generation and publication activities. */

import { failureSchema, StudyError } from '@study/contracts';
import { noteQuestionRequestedSchema } from '@study/contracts';
import { questionClassificationSchema } from '@study/contracts';
import { agentGeneration, defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { questionAgent } from '#server/features/notes/agents/question';
import { Notes } from '#server/features/notes/service/index';

import { isUnavailableNoteContent } from './internal/unavailable.ts';

export const noteQuestionWorkflow = defineWorkflow({
  name: 'conversation-question',
  version: 1,
  payload: Schema.Struct({ event: noteQuestionRequestedSchema }),
  success: Schema.Void,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

/** Checkpoints generation and publishes only while the question version remains current. */
export const noteQuestionRegistration = defineWorkflowHandler(noteQuestionWorkflow, {
  uses: { notes: Notes, classifier: agentGeneration(questionAgent) },
  execute: async ({ step, publish }, { event }) => {
    const input = { messageId: event.messageId, expectedActiveVersionId: event.versionId };

    try {
      const output = await step(
        { name: 'classify-question', success: questionClassificationSchema, retry: 'resumable' },
        async ({ notes, classifier }) => {
          const snapshot = await notes.questionSnapshot(input);

          if (snapshot.manual) return { kind: snapshot.kind ?? 'undetermined' };

          return classifier.generate(
            { text: snapshot.text },
            {
              maxRetries: 0,
              preflight: async () => {
                if ((await notes.questionSnapshot(input)).manual)
                  throw new StudyError('invalid_input', 'Question classification is manual');
              }
            }
          );
        }
      );

      await publish({ name: 'publish-question' }, ({ notes }) =>
        notes.publishQuestion({ ...input, ...output })
      );
    } catch (error) {
      if (!isUnavailableNoteContent(error)) throw error;
    }
  },
  triggers: [
    {
      subscription: 'conversation-question',
      event: 'NoteQuestionRequested',
      emits: ['NoteGenerationRequested']
    }
  ]
});

export const { handler: noteQuestionHandler } = noteQuestionRegistration;
