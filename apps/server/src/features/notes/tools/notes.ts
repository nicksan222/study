/** @file Exposes notebook note tools and their agent usage guides. */

import * as r from '@study/contracts';
import { noteSchema } from '@study/contracts';
import * as p from '@study/contracts';
import { defineTool } from '@study/server';
import { Schema } from 'effect';

import { Notes } from '#server/features/notes/index';
import { Projects } from '#server/features/projects/index';

const owner = { uses: { notes: Notes }, provide: [Notes.layer] };

export const noteTools = {
  list_notes: defineTool({
    description: 'List notebook notes with optional subject membership filter.',
    wiki: {
      when: 'Find study notes and resolve their IDs.',
      examples: ['Show my biology study notes.'],
      limits:
        'At most 100 per page. Pass next as before until null. Omit project for all notebooks; project=null finds unassigned notebooks. Assistant chats are separate.'
    },
    input: r.notePageInputSchema,
    output: r.notePageSchema,
    mutates: false,
    ...owner,
    execute: ({ notes }, input) => notes.notes(input)
  }),
  read_note: defineTool({
    description: 'Read a notebook note title and subject memberships.',
    wiki: {
      when: 'Inspect a known note before changing it.',
      examples: ['Which subjects is this note linked to?'],
      limits:
        'Requires an exact listed note ID. Use read_note_history for messages and list_pages for linked pages.'
    },
    input: r.noteIdInputSchema,
    output: noteSchema,
    mutates: false,
    ...owner,
    execute: ({ notes }, input) => notes.notebookNote(input.id)
  }),
  create_note: defineTool({
    description: 'Create a named notebook note or reuse an exact name in the same subject.',
    wiki: {
      when: 'The user asks to create a study note.',
      examples: ['Create a note called Exam revision in Biology.'],
      limits:
        'Title must contain 1–200 characters after trimming. Reuses the earliest notebook with the same exact name and requested subject (or no subject), so retries do not duplicate it. Does not start model work or create messages.'
    },
    input: r.createNoteInputSchema,
    output: noteSchema,
    mutates: true,
    ...owner,
    execute: ({ notes }, input) => notes.ensureNote(input)
  }),
  rename_note: defineTool({
    description: 'Rename an existing notebook note.',
    wiki: {
      when: 'The user asks to change a note title.',
      examples: ['Rename this note to Week 2 revision.'],
      limits:
        'Resolve the exact note ID first. Title must contain 1–200 characters. Preserves history and linked content.'
    },
    input: r.renameNoteInputSchema,
    output: noteSchema,
    mutates: true,
    ...owner,
    execute: async ({ notes }, input) => {
      await notes.notebookNote(input.id);

      return notes.renameNote(input);
    }
  }),
  read_note_history: defineTool({
    description: 'Read a page of saved messages in a notebook note or thread.',
    wiki: {
      when: 'Review notes, questions and replies from a note.',
      examples: ['What did we cover in my last biology note?'],
      limits:
        'At most 100 messages per page. Pass next as before for older messages until null. Read each message’s activeVersionId to identify its current text; message versions are historical variants. Optional threadRoot restricts a thread. Does not include linked page bodies.'
    },
    input: r.threadInputSchema,
    output: r.threadPageSchema,
    mutates: false,
    ...owner,
    execute: async ({ notes }, input) => {
      await notes.notebookNote(input.noteId);

      return notes.thread(input);
    }
  }),
  link_note_subject: membershipTool(
    'Link a notebook note to a subject.',
    'Link this note to Biology.',
    true
  ),
  unlink_note_subject: membershipTool(
    'Unlink a notebook note from a subject.',
    'Unlink this note from Biology.',
    false
  )
} as const;

function membershipTool(description: string, example: string, add: boolean) {
  return defineTool({
    description,
    wiki: {
      when: 'Change which subjects contain a note.',
      examples: [example],
      limits:
        'Resolve both exact IDs first. Notes may belong to several subjects. Preserves messages and pages; retries are safe.'
    },
    input: p.projectNoteInputSchema,
    output: Schema.Boolean,
    mutates: true,
    uses: { notes: Notes, projects: Projects },
    provide: [Projects.layer, Notes.layer],
    execute: async ({ notes, projects }, input) => {
      await notes.notebookNote(input.noteId);
      await (add ? projects.addNote(input) : projects.removeNote(input));

      return true;
    }
  });
}
