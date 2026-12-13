import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import { AssistantTool } from '#core/ai';

import { createSchema } from '../dto/create-page.dto.ts';
import { listSchema, versionsSchema } from '../dto/list-pages.dto.ts';
import {
  archiveSchema,
  linkSchema,
  metadataSchema,
  pageKeySchema,
  projectLinkSchema,
  versionKeySchema
} from '../dto/page-inputs.dto.ts';
import { restoreSchema, saveSchema } from '../dto/save-page.dto.ts';
import type { EditOutcome } from '../entities/page-edit.entity.ts';
import type { Page, PageList, PageVersion, PageVersionPage } from '../entities/page.entity.ts';
import { PagesService } from '../pages.service.ts';

const membership = {
  limits:
    'Resolve both exact IDs first. Membership changes preserve the page body. Repeating the same change is safe.'
};

/** Authored pages the Assistant can find, read, write, restore and link. */
@Injectable()
export class AssistantPagesTools {
  constructor(private readonly pages: PagesService) {}

  @AssistantTool({
    name: 'list_pages',
    description: 'List authored pages with subject, note and archive filters.',
    inputSchema: listSchema,
    mutates: false,
    when: 'Find pages and their exact IDs.',
    examples: ['Find my biology notes.'],
    limits:
      'At most 100 per page. Pass nextCursor as cursor until null. Sources and chat messages are separate content.'
  })
  async listPages(input: z.infer<typeof listSchema>): Promise<PageList> {
    return this.pages.list(input);
  }

  @AssistantTool({
    name: 'read_page',
    description: 'Read page metadata and the current anchored body.',
    inputSchema: pageKeySchema,
    mutates: false,
    when: 'Inspect content and current version before editing.',
    examples: ['Read my photosynthesis page.'],
    limits:
      'Use a listed page ID. Head version may be null; preserve anchors and citations when editing.'
  })
  async readPage(input: z.infer<typeof pageKeySchema>): Promise<Page> {
    return this.pages.get(input);
  }

  @AssistantTool({
    name: 'create_page',
    description: 'Create an authored page with a reusable creation key.',
    inputSchema: createSchema,
    mutates: true,
    when: 'The user asks to write and save a page.',
    examples: ['Create a study guide about cell division.'],
    limits:
      'Use a stable createKey for retries of one intent, and a new key for a different intent. Supply canonical anchored blocks and truthful exact inputs/citations, using empty evidence arrays for original prose. Optional projectId and noteId link existing entities.'
  })
  async createPage(input: z.infer<typeof createSchema>): Promise<Page> {
    if (input.noteId !== undefined) await this.pages.notes().notebookNote(input.noteId);

    return this.pages.create(input);
  }

  @AssistantTool({
    name: 'save_page',
    description: 'Save a new authored body against the version last read.',
    inputSchema: saveSchema,
    mutates: true,
    when: 'Edit the body of an existing page.',
    examples: ['Add a worked example to my notes.'],
    limits:
      'Read the page first and send its head version as expectedVersionId. Preserve block IDs for retained content. Reuse key only for retries of this exact edit. A conflict retains the submitted version but does not replace the current head; inspect both versions before reconciling.'
  })
  async savePage(input: z.infer<typeof saveSchema>): Promise<EditOutcome> {
    return this.pages.save(input);
  }

  @AssistantTool({
    name: 'update_page_metadata',
    description: 'Update page title and description with optimistic checks.',
    inputSchema: metadataSchema,
    mutates: true,
    when: 'Rename a page or change its description.',
    examples: ['Rename my notes to Cellular Biology.'],
    limits:
      'Read current title/description first and supply expectedTitle/expectedDescription. Preserve any field the user did not request changing. A conflict requires rereading.'
  })
  async updatePageMetadata(input: z.infer<typeof metadataSchema>): Promise<Page> {
    return this.pages.updateMetadata(input);
  }

  @AssistantTool({
    name: 'archive_page',
    description: 'Archive or unarchive a page.',
    inputSchema: archiveSchema,
    mutates: true,
    when: 'Change whether a page appears among active pages.',
    examples: ['Archive my old revision notes.'],
    limits:
      'Resolve the exact page first. Archiving preserves body and history; archived pages can be listed with archived=true.'
  })
  async archivePage(input: z.infer<typeof archiveSchema>): Promise<Page> {
    return this.pages.archive(input);
  }

  @AssistantTool({
    name: 'list_page_versions',
    description: 'List immutable page versions.',
    inputSchema: versionsSchema,
    mutates: false,
    when: 'Inspect history before comparing or restoring an edit.',
    examples: ['Show earlier versions of my notes.'],
    limits: 'At most 100 per page; pass nextCursor as cursor. Retired bodies may be unavailable.'
  })
  async listPageVersions(input: z.infer<typeof versionsSchema>): Promise<PageVersionPage> {
    return this.pages.versions(input);
  }

  @AssistantTool({
    name: 'read_page_version',
    description: 'Read a specific immutable page version.',
    inputSchema: versionKeySchema,
    mutates: false,
    when: 'Inspect the complete body and evidence of an earlier version.',
    examples: ['Read the version before my last edit.'],
    limits: 'Use exact version IDs from page history. Does not change the current version.'
  })
  async readPageVersion(input: z.infer<typeof versionKeySchema>): Promise<PageVersion> {
    return this.pages.version(input);
  }

  @AssistantTool({
    name: 'restore_page_version',
    description: 'Restore an earlier page body as a new version.',
    inputSchema: restoreSchema,
    mutates: true,
    when: 'The user requests undoing a page edit.',
    examples: ['Restore my notes to the previous version.'],
    limits:
      'Read the current head and version history first. Requires expectedVersionId and a stable key. Handle conflicts explicitly; restoration retains history.'
  })
  async restorePageVersion(input: z.infer<typeof restoreSchema>): Promise<EditOutcome> {
    return this.pages.restore(input);
  }

  @AssistantTool({
    name: 'link_page_subject',
    description: 'Link an existing page to a subject.',
    inputSchema: projectLinkSchema,
    mutates: true,
    when: 'The user requests changing a page’s subject membership.',
    examples: ['Link my biology notes to this subject.'],
    ...membership
  })
  async linkPageSubject(input: z.infer<typeof projectLinkSchema>): Promise<boolean> {
    await this.pages.attachProject(input);

    return true;
  }

  @AssistantTool({
    name: 'unlink_page_subject',
    description: 'Unlink an existing page from a subject.',
    inputSchema: projectLinkSchema,
    mutates: true,
    when: 'The user requests changing a page’s subject membership.',
    examples: ['Unlink my biology notes from this subject.'],
    ...membership
  })
  async unlinkPageSubject(input: z.infer<typeof projectLinkSchema>): Promise<boolean> {
    await this.pages.detachProject(input);

    return true;
  }

  @AssistantTool({
    name: 'link_page_note',
    description: 'Link an existing page to a note.',
    inputSchema: linkSchema,
    mutates: true,
    when: 'The user requests changing a page’s note membership.',
    examples: ['Link my biology notes to this note.'],
    ...membership
  })
  async linkPageNote(input: z.infer<typeof linkSchema>): Promise<boolean> {
    await this.pages.notes().notebookNote(input.noteId);
    await this.pages.attach(input);

    return true;
  }

  @AssistantTool({
    name: 'unlink_page_note',
    description: 'Unlink an existing page from a note.',
    inputSchema: linkSchema,
    mutates: true,
    when: 'The user requests changing a page’s note membership.',
    examples: ['Unlink my biology notes from this note.'],
    ...membership
  })
  async unlinkPageNote(input: z.infer<typeof linkSchema>): Promise<boolean> {
    await this.pages.notes().notebookNote(input.noteId);
    await this.pages.detach(input);

    return true;
  }
}
