/** @file Exposes server-bound read and edit capabilities for one notebook; owning services enforce membership and versions. */

import { messageIdSchema, sourceIdSchema, versionIdSchema } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import * as r from '@study/contracts';
import { chatMessageSchema } from '@study/contracts';
import * as e from '@study/contracts';
import * as d from '@study/contracts';
import * as ds from '@study/contracts';
import * as sources from '@study/contracts';
import { documentSchema } from '@study/contracts';
import { defineTool } from '@study/server';
import { Schema } from 'effect';

import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';
import { Sources } from '#server/features/sources/index';

const pageSummary = Schema.Struct({
  id: ds.summarySchema.fields.id,
  title: Schema.String,
  headVersionId: ds.summarySchema.fields.headVersionId
});

const pageDetail = Schema.Struct({
  ...pageSummary.fields,
  document: Schema.NullOr(documentSchema)
});

const wiki = {
  when: 'Work with the current note only.',
  examples: ['Explain and improve the notes in this note.'] as const,
  limits: 'Scope is fixed by the server. No cross-note access.'
};

export function noteAssistantTools(noteId: NoteId) {
  const owner = {
    uses: { notes: Notes, pages: Pages, sources: Sources },
    provide: [Notes.layer, Pages.layer, Sources.layer]
  };
  const history = Schema.Struct({
    limit: r.threadInputSchema.fields.limit,
    before: Schema.optional(messageIdSchema)
  });

  return {
    read_note_context: defineTool({
      description:
        'Read the current notebook title, latest notes and available pages and sources. Start here.',
      wiki,
      input: Schema.Record(Schema.String, Schema.Never),
      output: Schema.Struct({
        title: Schema.String,
        notes: r.threadPageSchema,
        pages: Schema.Struct({
          items: Schema.Array(pageSummary),
          nextCursor: ds.pageListSchema.fields.nextCursor
        }),
        sources: Schema.Array(sources.noteSourceSchema)
      }),
      mutates: false,
      ...owner,
      execute: async ({ notes, pages, sources }) => {
        const note = await notes.notebookNote(noteId);
        const thread = await notes.thread({ noteId, limit: 30 });
        const linked = await pages.pages({ noteId, limit: 100, archived: false });
        const attached = await sources.noteSources({ noteId, limit: 100 });

        return {
          title: note.title,
          notes: thread,
          pages: {
            ...linked,
            items: linked.items.map(({ id, title, headVersionId }) => ({
              id,
              title,
              headVersionId
            }))
          },
          sources: attached
        };
      }
    }),
    read_note_history: defineTool({
      description: 'Page older notes in this notebook, newest first.',
      wiki,
      input: history,
      output: r.threadPageSchema,
      mutates: false,
      ...owner,
      execute: async ({ notes }, input) => {
        await notes.notebookNote(noteId);

        return notes.thread({ ...input, noteId });
      }
    }),
    edit_note_message: defineTool({
      description:
        'Save a new version of an existing note in this notebook, with its exact last-read version.',
      wiki,
      input: Schema.Struct({
        messageId: messageIdSchema,
        expectedActiveVersionId: versionIdSchema,
        text: Schema.String.check(Schema.isMaxLength(100000))
      }),
      output: chatMessageSchema,
      mutates: true,
      ...owner,
      execute: async ({ notes }, input) => {
        await notes.notebookNote(noteId);

        return notes.editNoteNote(noteId, input);
      }
    }),
    list_pages: defineTool({
      description: 'List authored pages linked to this notebook.',
      wiki,
      input: Schema.Struct({
        limit: d.listSchema.fields.limit,
        cursor: d.listSchema.fields.cursor
      }),
      output: Schema.Struct({
        items: Schema.Array(pageSummary),
        nextCursor: ds.pageListSchema.fields.nextCursor
      }),
      mutates: false,
      ...owner,
      execute: async ({ notes, pages }, input) => {
        await notes.notebookNote(noteId);
        const page = await pages.pages({ ...input, noteId, archived: false });

        return {
          ...page,
          items: page.items.map(({ id, title, headVersionId }) => ({ id, title, headVersionId }))
        };
      }
    }),
    read_page: defineTool({
      description: 'Read the current anchored body of a page linked to this notebook.',
      wiki,
      input: Schema.Struct({ id: d.pageKeySchema.fields.id }),
      output: pageDetail,
      mutates: false,
      ...owner,
      execute: async ({ notes, pages }, input) => {
        await notes.notebookNote(noteId);
        const doc = await pages.page({ ...input, noteId });

        return {
          id: doc.id,
          title: doc.title,
          headVersionId: doc.headVersionId,
          document: doc.version?.document ?? null
        };
      }
    }),
    save_page: defineTool({
      description:
        'Save a version of a linked authored page. Preserve block IDs. Version conflicts retain an alternative rather than overwriting.',
      wiki,
      input: e.saveSchema,
      output: e.editOutcomeSchema,
      mutates: true,
      ...owner,
      execute: async ({ notes, pages }, input) => {
        await notes.notebookNote(noteId);

        return pages.saveInNote(noteId, input);
      }
    }),
    list_note_sources: defineTool({
      description:
        'List attached sources, including extraction availability. Page using the last position.',
      wiki,
      input: Schema.Struct({
        limit: sources.noteSourcesInputSchema.fields.limit,
        afterPosition: sources.noteSourcesInputSchema.fields.afterPosition
      }),
      output: Schema.Array(sources.noteSourceSchema),
      mutates: false,
      ...owner,
      execute: async ({ notes, sources }, input) => {
        await notes.notebookNote(noteId);

        return sources.noteSources({ ...input, noteId });
      }
    }),
    read_note_source: defineTool({
      description:
        'Read the latest extraction of an attached source. Null means its extraction is not available.',
      wiki,
      input: Schema.Struct({ id: sourceIdSchema }),
      output: Schema.NullOr(sources.exactExtractionSchema),
      mutates: false,
      ...owner,
      execute: async ({ notes, sources }, { id }) => {
        await notes.notebookNote(noteId);

        return sources.noteSourceExtraction({ noteId, sourceId: id });
      }
    })
  };
}
