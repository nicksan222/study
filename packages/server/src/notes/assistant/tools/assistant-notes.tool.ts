import { Injectable } from '@nestjs/common';
import { projectNoteInputSchema } from '@study/server/api';
import type { z } from 'zod';

import { AssistantTool } from '#core/ai';

import { ProjectsService } from '../../../projects/projects.service.ts';
import {
  createNoteInputSchema,
  noteIdInputSchema,
  renameNoteInputSchema
} from '../../dto/note-inputs.dto.ts';
import { notePageInputSchema } from '../../dto/note-page.dto.ts';
import type { NotePage } from '../../dto/note-page.dto.ts';
import { threadInputSchema } from '../../dto/thread-page.dto.ts';
import type { ThreadPage } from '../../dto/thread-page.dto.ts';
import type { Note } from '../../entities/note.entity.ts';
import { NotesService } from '../../notes.service.ts';

const membership = {
  when: 'Change which subjects contain a note.',
  limits:
    'Resolve both exact IDs first. Notes may belong to several subjects. Preserves messages and pages; retries are safe.'
};

/** Notebook notes the Assistant can list, read, create, rename and file under subjects. */
@Injectable()
export class AssistantNotesTools {
  constructor(
    private readonly notes: NotesService,
    private readonly projects: ProjectsService
  ) {}

  @AssistantTool({
    name: 'list_notes',
    description: 'List notebook notes with optional subject membership filter.',
    inputSchema: notePageInputSchema,
    mutates: false,
    when: 'Find study notes and resolve their IDs.',
    examples: ['Show my biology study notes.'],
    limits:
      'At most 100 per page. Pass next as before until null. Omit project for all notebooks; project=null finds unassigned notebooks. Assistant chats are separate.'
  })
  async listNotes(input: z.infer<typeof notePageInputSchema>): Promise<NotePage> {
    return this.notes.list(input);
  }

  @AssistantTool({
    name: 'read_note',
    description: 'Read a notebook note title and subject memberships.',
    inputSchema: noteIdInputSchema,
    mutates: false,
    when: 'Inspect a known note before changing it.',
    examples: ['Which subjects is this note linked to?'],
    limits:
      'Requires an exact listed note ID. Use read_note_history for messages and list_pages for linked pages.'
  })
  async readNote({ id }: z.infer<typeof noteIdInputSchema>): Promise<Note> {
    return this.notes.notebookNote(id);
  }

  @AssistantTool({
    name: 'create_note',
    description: 'Create a named notebook note or reuse an exact name in the same subject.',
    inputSchema: createNoteInputSchema,
    mutates: true,
    when: 'The user asks to create a study note.',
    examples: ['Create a note called Exam revision in Biology.'],
    limits:
      'Title must contain 1–200 characters after trimming. Reuses the earliest notebook with the same exact name and requested subject (or no subject), so retries do not duplicate it. Does not start model work or create messages.'
  })
  async createNote(input: z.infer<typeof createNoteInputSchema>): Promise<Note> {
    return this.notes.ensureNote(input);
  }

  @AssistantTool({
    name: 'rename_note',
    description: 'Rename an existing notebook note.',
    inputSchema: renameNoteInputSchema,
    mutates: true,
    when: 'The user asks to change a note title.',
    examples: ['Rename this note to Week 2 revision.'],
    limits:
      'Resolve the exact note ID first. Title must contain 1–200 characters. Preserves history and linked content.'
  })
  async renameNote(input: z.infer<typeof renameNoteInputSchema>): Promise<Note> {
    await this.notes.notebookNote(input.id);

    return this.notes.rename(input);
  }

  @AssistantTool({
    name: 'read_note_history',
    description: 'Read a page of saved messages in a notebook note or thread.',
    inputSchema: threadInputSchema,
    mutates: false,
    when: 'Review notes, questions and replies from a note.',
    examples: ['What did we cover in my last biology note?'],
    limits:
      'At most 100 messages per page. Pass next as before for older messages until null. Read each message’s activeVersionId to identify its current text; message versions are historical variants. Optional threadRoot restricts a thread. Does not include linked page bodies.'
  })
  async readNoteHistory(input: z.infer<typeof threadInputSchema>): Promise<ThreadPage> {
    await this.notes.notebookNote(input.noteId);

    return this.notes.thread(input);
  }

  @AssistantTool({
    name: 'link_note_subject',
    description: 'Link a notebook note to a subject.',
    inputSchema: projectNoteInputSchema,
    mutates: true,
    examples: ['Link this note to Biology.'],
    ...membership
  })
  async linkNoteSubject(input: z.infer<typeof projectNoteInputSchema>): Promise<boolean> {
    await this.notes.notebookNote(input.noteId);
    await this.projects.addNote(input);

    return true;
  }

  @AssistantTool({
    name: 'unlink_note_subject',
    description: 'Unlink a notebook note from a subject.',
    inputSchema: projectNoteInputSchema,
    mutates: true,
    examples: ['Unlink this note from Biology.'],
    ...membership
  })
  async unlinkNoteSubject(input: z.infer<typeof projectNoteInputSchema>): Promise<boolean> {
    await this.notes.notebookNote(input.noteId);
    await this.projects.removeNote(input);

    return true;
  }
}
