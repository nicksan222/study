import { Injectable } from '@nestjs/common';
import { listSchema, noteSourcesInputSchema, pageKeySchema, saveSchema } from '@study/server/api';
import type { EditOutcome, ExactExtraction, NoteSource, PageList } from '@study/server/api';
import { z } from 'zod';

import { AssistantTool } from '#core/ai';

import { messageIdSchema, sourceIdSchema, versionIdSchema } from '../../../api/ids.ts';
import { PagesService } from '../../../pages/pages.service.ts';
import { SourcesService } from '../../../sources/sources.service.ts';
import { threadInputSchema } from '../../dto/thread-page.dto.ts';
import type { ThreadPage } from '../../dto/thread-page.dto.ts';
import type { ChatMessage } from '../../entities/chat-message.entity.ts';
import { NotesService } from '../../notes.service.ts';
import { AssistantRuns } from '../assistant-runs.service.ts';
import type { AssistantToolContext } from '../assistant-runs.types.ts';

const wiki = {
  when: 'Work with the current note only.',
  examples: ['Explain and improve the notes in this note.'],
  limits: 'Scope is fixed by the server. No cross-note access.'
};

const noInput = z.strictObject({});

const history = z.object({
  limit: threadInputSchema.shape.limit,
  before: messageIdSchema.optional()
});

const edit = z.object({
  messageId: messageIdSchema,
  expectedActiveVersionId: versionIdSchema,
  text: z.string().max(100000)
});

const pageList = z.object({ limit: listSchema.shape.limit, cursor: listSchema.shape.cursor });

const pageKey = z.object({ id: pageKeySchema.shape.id });

const sourceList = z.object({
  limit: noteSourcesInputSchema.shape.limit,
  afterPosition: noteSourcesInputSchema.shape.afterPosition
});

const sourceKey = z.object({ id: sourceIdSchema });

type PageSummaries = {
  items: Pick<PageList['items'][number], 'id' | 'title' | 'headVersionId'>[];
} & Omit<PageList, 'items'>;

function summaries(list: PageList): PageSummaries {
  return {
    ...list,
    items: list.items.map(({ id, title, headVersionId }) => ({ id, title, headVersionId }))
  };
}

/** Reads and edits of the one notebook a scoped Assistant chat belongs to. */
@Injectable()
export class NotebookAssistantTools {
  constructor(
    private readonly notes: NotesService,
    private readonly pages: PagesService,
    private readonly sources: SourcesService,
    private readonly runs: AssistantRuns
  ) {}

  @AssistantTool({
    name: 'read_note_context',
    description:
      'Read the current notebook title, latest notes and available pages and sources. Start here.',
    inputSchema: noInput,
    mutates: false,
    ...wiki
  })
  async readNoteContext(_input: z.infer<typeof noInput>, context: AssistantToolContext) {
    const noteId = this.runs.scope(context);
    const note = await this.notes.notebookNote(noteId);

    return {
      title: note.title,
      notes: await this.notes.thread({ noteId, limit: 30 }),
      pages: summaries(await this.pages.list({ noteId, limit: 100, archived: false })),
      sources: await this.sources.noteSources({ noteId, limit: 100 })
    };
  }

  @AssistantTool({
    name: 'note_history',
    description: 'Page older notes in this notebook, newest first.',
    inputSchema: history,
    mutates: false,
    ...wiki
  })
  async noteHistory(
    input: z.infer<typeof history>,
    context: AssistantToolContext
  ): Promise<ThreadPage> {
    const noteId = await this.notebook(context);

    return this.notes.thread({ ...input, noteId });
  }

  @AssistantTool({
    name: 'edit_note_message',
    description:
      'Save a new version of an existing note in this notebook, with its exact last-read version.',
    inputSchema: edit,
    mutates: true,
    ...wiki
  })
  async editNoteMessage(
    input: z.infer<typeof edit>,
    context: AssistantToolContext
  ): Promise<ChatMessage> {
    return this.notes.editNoteNote(await this.notebook(context), input);
  }

  @AssistantTool({
    name: 'list_note_pages',
    description: 'List authored pages linked to this notebook.',
    inputSchema: pageList,
    mutates: false,
    ...wiki
  })
  async listNotePages(
    input: z.infer<typeof pageList>,
    context: AssistantToolContext
  ): Promise<PageSummaries> {
    const noteId = await this.notebook(context);

    return summaries(await this.pages.list({ ...input, noteId, archived: false }));
  }

  @AssistantTool({
    name: 'read_note_page',
    description: 'Read the current anchored body of a page linked to this notebook.',
    inputSchema: pageKey,
    mutates: false,
    ...wiki
  })
  async readNotePage({ id }: z.infer<typeof pageKey>, context: AssistantToolContext) {
    const page = await this.pages.get({ id, noteId: await this.notebook(context) });

    return {
      id: page.id,
      title: page.title,
      headVersionId: page.headVersionId,
      document: page.version?.document ?? null
    };
  }

  @AssistantTool({
    name: 'save_note_page',
    description:
      'Save a version of a linked authored page. Preserve block IDs. Version conflicts retain an alternative rather than overwriting.',
    inputSchema: saveSchema,
    mutates: true,
    ...wiki
  })
  async saveNotePage(
    input: z.infer<typeof saveSchema>,
    context: AssistantToolContext
  ): Promise<EditOutcome> {
    return this.pages.saveInNote(await this.notebook(context), input);
  }

  @AssistantTool({
    name: 'list_note_sources',
    description:
      'List attached sources, including extraction availability. Page using the last position.',
    inputSchema: sourceList,
    mutates: false,
    ...wiki
  })
  async listNoteSources(
    input: z.infer<typeof sourceList>,
    context: AssistantToolContext
  ): Promise<NoteSource[]> {
    return this.sources.noteSources({ ...input, noteId: await this.notebook(context) });
  }

  @AssistantTool({
    name: 'read_note_source',
    description:
      'Read the latest extraction of an attached source. Null means its extraction is not available.',
    inputSchema: sourceKey,
    mutates: false,
    ...wiki
  })
  async readNoteSource(
    { id }: z.infer<typeof sourceKey>,
    context: AssistantToolContext
  ): Promise<ExactExtraction | null> {
    return this.sources.noteSourceExtraction({
      noteId: await this.notebook(context),
      sourceId: id
    });
  }

  /** The scoped notebook, checked to still exist. */
  private async notebook(context: AssistantToolContext) {
    const noteId = this.runs.scope(context);

    await this.notes.notebookNote(noteId);

    return noteId;
  }
}
