/** @file Exposes authored page tools and their agent usage guides. */

import {
  createSchema,
  saveSchema,
  editOutcomeSchema,
  restoreSchema,
  listSchema,
  pageKeySchema,
  metadataSchema,
  archiveSchema,
  versionsSchema,
  versionKeySchema,
  projectLinkSchema,
  linkSchema,
  pageListSchema,
  detailSchema,
  pageVersionPageSchema,
  versionSchema
} from '@study/contracts';
import { defineTool } from '@study/server';
import { Schema } from 'effect';

import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';

const owner = { uses: { pages: Pages }, provide: [Pages.layer] };

const withNotes = { uses: { pages: Pages, notes: Notes }, provide: [Pages.layer, Notes.layer] };

export const pageTools = {
  list_pages: defineTool({
    description: 'List authored pages with subject, note and archive filters.',
    wiki: {
      when: 'Find pages and their exact IDs.',
      examples: ['Find my biology notes.'],
      limits:
        'At most 100 per page. Pass nextCursor as cursor until null. Sources and chat messages are separate content.'
    },
    input: listSchema,
    output: pageListSchema,
    mutates: false,
    ...owner,
    execute: ({ pages }, input) => pages.pages(input)
  }),
  read_page: defineTool({
    description: 'Read page metadata and the current anchored body.',
    wiki: {
      when: 'Inspect content and current version before editing.',
      examples: ['Read my photosynthesis page.'],
      limits:
        'Use a listed page ID. Head version may be null; preserve anchors and citations when editing.'
    },
    input: pageKeySchema,
    output: detailSchema,
    mutates: false,
    ...owner,
    execute: ({ pages }, input) => pages.page(input)
  }),
  create_page: defineTool({
    description: 'Create an authored page with a reusable creation key.',
    wiki: {
      when: 'The user asks to write and save a page.',
      examples: ['Create a study guide about cell division.'],
      limits:
        'Use a stable createKey for retries of one intent, and a new key for a different intent. Supply canonical anchored blocks and truthful exact inputs/citations, using empty evidence arrays for original prose. Optional projectId and noteId link existing entities.'
    },
    input: createSchema,
    output: detailSchema,
    mutates: true,
    ...withNotes,
    execute: async ({ pages, notes }, input) => {
      if (input.noteId !== undefined) await notes.notebookNote(input.noteId);

      return pages.create(input);
    }
  }),
  save_page: defineTool({
    description: 'Save a new authored body against the version last read.',
    wiki: {
      when: 'Edit the body of an existing page.',
      examples: ['Add a worked example to my notes.'],
      limits:
        'Read the page first and send its head version as expectedVersionId. Preserve block IDs for retained content. Reuse key only for retries of this exact edit. A conflict retains the submitted version but does not replace the current head; inspect both versions before reconciling.'
    },
    input: saveSchema,
    output: editOutcomeSchema,
    mutates: true,
    ...owner,
    execute: ({ pages }, input) => pages.save(input)
  }),
  update_page_metadata: defineTool({
    description: 'Update page title and description with optimistic checks.',
    wiki: {
      when: 'Rename a page or change its description.',
      examples: ['Rename my notes to Cellular Biology.'],
      limits:
        'Read current title/description first and supply expectedTitle/expectedDescription. Preserve any field the user did not request changing. A conflict requires rereading.'
    },
    input: metadataSchema,
    output: detailSchema,
    mutates: true,
    ...owner,
    execute: ({ pages }, input) => pages.updateMetadata(input)
  }),
  archive_page: defineTool({
    description: 'Archive or unarchive a page.',
    wiki: {
      when: 'Change whether a page appears among active pages.',
      examples: ['Archive my old revision notes.'],
      limits:
        'Resolve the exact page first. Archiving preserves body and history; archived pages can be listed with archived=true.'
    },
    input: archiveSchema,
    output: detailSchema,
    mutates: true,
    ...owner,
    execute: ({ pages }, input) => pages.archive(input)
  }),
  list_page_versions: defineTool({
    description: 'List immutable page versions.',
    wiki: {
      when: 'Inspect history before comparing or restoring an edit.',
      examples: ['Show earlier versions of my notes.'],
      limits: 'At most 100 per page; pass nextCursor as cursor. Retired bodies may be unavailable.'
    },
    input: versionsSchema,
    output: pageVersionPageSchema,
    mutates: false,
    ...owner,
    execute: ({ pages }, input) => pages.versions(input)
  }),
  read_page_version: defineTool({
    description: 'Read a specific immutable page version.',
    wiki: {
      when: 'Inspect the complete body and evidence of an earlier version.',
      examples: ['Read the version before my last edit.'],
      limits: 'Use exact version IDs from page history. Does not change the current version.'
    },
    input: versionKeySchema,
    output: versionSchema,
    mutates: false,
    ...owner,
    execute: ({ pages }, input) => pages.version(input)
  }),
  restore_page_version: defineTool({
    description: 'Restore an earlier page body as a new version.',
    wiki: {
      when: 'The user requests undoing a page edit.',
      examples: ['Restore my notes to the previous version.'],
      limits:
        'Read the current head and version history first. Requires expectedVersionId and a stable key. Handle conflicts explicitly; restoration retains history.'
    },
    input: restoreSchema,
    output: editOutcomeSchema,
    mutates: true,
    ...owner,
    execute: ({ pages }, input) => pages.restore(input)
  }),
  link_page_subject: defineTool({
    description: 'Link an existing page to a subject.',
    wiki: {
      when: 'The user requests changing a page’s subject membership.',
      examples: ['Link my biology notes to this subject.'],
      limits:
        'Resolve both exact IDs first. Membership changes preserve the page body. Repeating the same change is safe.'
    },
    input: projectLinkSchema,
    output: Schema.Boolean,
    mutates: true,
    ...owner,
    execute: async ({ pages }, input) => {
      await pages.attachProject(input);

      return true;
    }
  }),
  unlink_page_subject: defineTool({
    description: 'Unlink an existing page from a subject.',
    wiki: {
      when: 'The user requests changing a page’s subject membership.',
      examples: ['Unlink my biology notes from this subject.'],
      limits:
        'Resolve both exact IDs first. Membership changes preserve the page body. Repeating the same change is safe.'
    },
    input: projectLinkSchema,
    output: Schema.Boolean,
    mutates: true,
    ...owner,
    execute: async ({ pages }, input) => {
      await pages.detachProject(input);

      return true;
    }
  }),
  link_page_note: defineTool({
    description: 'Link an existing page to a note.',
    wiki: {
      when: 'The user requests changing a page’s note membership.',
      examples: ['Link my biology notes to this note.'],
      limits:
        'Resolve both exact IDs first. Membership changes preserve the page body. Repeating the same change is safe.'
    },
    input: linkSchema,
    output: Schema.Boolean,
    mutates: true,
    ...withNotes,
    execute: async ({ pages, notes }, input) => {
      await notes.notebookNote(input.noteId);
      await pages.attach(input);

      return true;
    }
  }),
  unlink_page_note: defineTool({
    description: 'Unlink an existing page from a note.',
    wiki: {
      when: 'The user requests changing a page’s note membership.',
      examples: ['Unlink my biology notes from this note.'],
      limits:
        'Resolve both exact IDs first. Membership changes preserve the page body. Repeating the same change is safe.'
    },
    input: linkSchema,
    output: Schema.Boolean,
    mutates: true,
    ...withNotes,
    execute: async ({ pages, notes }, input) => {
      await notes.notebookNote(input.noteId);
      await pages.detach(input);

      return true;
    }
  })
} as const;
