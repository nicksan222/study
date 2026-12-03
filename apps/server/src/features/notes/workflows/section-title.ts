/** @file Generates durable version-bound section titles independently of question classification. */

import {
  failureSchema,
  StudyError,
  noteSectionTitleRequestedSchema,
  sectionTitleTextSchema
} from '@study/contracts';
import { agentGeneration, defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { sectionTitleAgent } from '#server/features/notes/agents/section-title';
import { Notes } from '#server/features/notes/service/index';

import { isUnavailableNoteContent } from './internal/unavailable.ts';

const noteSectionTitleWorkflow = defineWorkflow({
  name: 'note-section-title',
  version: 1,
  payload: Schema.Struct({ event: noteSectionTitleRequestedSchema }),
  success: Schema.Void,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const noteSectionTitleRegistration = defineWorkflowHandler(noteSectionTitleWorkflow, {
  uses: { notes: Notes, sectionTitles: agentGeneration(sectionTitleAgent) },
  execute: async ({ step, publish }, { event }) => {
    const input = { messageId: event.messageId, expectedActiveVersionId: event.versionId };

    try {
      const title = await step(
        { name: 'generate-section-title', success: sectionTitleTextSchema, retry: 'resumable' },
        async ({ notes, sectionTitles }) => {
          const snapshot = await notes.sectionTitleSnapshot(input);

          if (snapshot.noteId !== event.noteId)
            throw new StudyError('invalid_input', 'Section title event identity mismatch');

          if (snapshot.title) return snapshot.title;

          const result = await sectionTitles.generate(
            { prompt: JSON.stringify({ text: snapshot.text }) },
            { maxRetries: 0, preflight: () => notes.sectionTitleSnapshot(input) }
          );
          const title = result.trim();

          if (!title) throw new StudyError('transient', 'Generated section title is empty');

          return title;
        }
      );

      await publish({ name: 'publish-section-title' }, ({ notes }) =>
        notes.publishSectionTitle({ ...input, title })
      );
    } catch (error) {
      if (!isUnavailableNoteContent(error)) throw error;
    }
  },
  triggers: [{ subscription: 'note-section-title', event: 'NoteSectionTitleRequested', emits: [] }]
});
