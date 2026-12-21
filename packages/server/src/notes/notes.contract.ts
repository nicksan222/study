import { z } from 'zod';

import { noteStudyInputSchema } from '#api/inputs';
import { allDependencies, mutation, query } from '#api/protocol';

import { assistantChatsInputSchema, assistantChatsSchema } from './dto/assistant-chats.dto.ts';
import {
  assistantAskInputSchema,
  assistantChatStartSchema,
  assistantContextInputSchema,
  assistantNoteInputSchema,
  noteAssistantInputSchema
} from './dto/assistant-inputs.dto.ts';
import {
  convertMessageInputSchema,
  editMessageInputSchema,
  messageIdInputSchema,
  postMessageInputSchema,
  questionVersionInputSchema,
  reanswerInputSchema,
  replyVersionInputSchema,
  rewriteMessageInputSchema,
  setActiveVersionInputSchema,
  setMessageKindInputSchema,
  updateMessageDescriptionInputSchema
} from './dto/message-inputs.dto.ts';
import { noteArchiveInputSchema, setNoteItemArchivedSchema } from './dto/note-archive.dto.ts';
import {
  captureStudyEvidenceInputSchema,
  countNotesInputSchema,
  createNoteInputSchema,
  createUntitledNoteInputSchema,
  importNoteInputSchema,
  mergeNotesInputSchema,
  noteBodyInputSchema,
  noteIdInputSchema,
  renameNoteInputSchema,
  saveNoteBodyInputSchema
} from './dto/note-inputs.dto.ts';
import { notePageInputSchema, notePageSchema } from './dto/note-page.dto.ts';
import {
  captureNoteContextSchema,
  noteSelectionInputSchema,
  updateNoteSelectionSchema
} from './dto/note-selection.dto.ts';
import { noteWorkInputSchema, noteWorkPageSchema } from './dto/note-work.dto.ts';
import {
  askInputSchema,
  replyRequestInputSchema,
  replySnapshotInputSchema
} from './dto/reply-inputs.dto.ts';
import { transformSuggestionInputSchema } from './dto/suggest-transform-field.dto.ts';
import { threadInputSchema, threadPageSchema } from './dto/thread-page.dto.ts';
import { archivedNoteItemSchema } from './entities/archived-note-item.entity.ts';
import { assistantContextSchema } from './entities/assistant.entity.ts';
import {
  chatMessageSchema,
  messageVersionCitationsSchema
} from './entities/chat-message.entity.ts';
import { noteBodySchema } from './entities/note-body.entity.ts';
import { noteSelectionSchema, runSelectionContextSchema } from './entities/note-context.entity.ts';
import { noteDeletionSchema } from './entities/note-deletion.entity.ts';
import { noteSummariesSchema } from './entities/note-summary.entity.ts';
import { noteSchema } from './entities/note.entity.ts';
import {
  askResultSchema,
  replyRequestSchema,
  replySnapshotSchema,
  replyVersionSchema
} from './entities/reply.entity.ts';
import { titleRequestSchema } from './entities/title.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const writes = { changes: ['notes'] } as const;

export const notesContract = {
  body: query(noteBodyInputSchema, noteBodySchema, {
    dependencies: ['notes'],
    refresh: 'database'
  }),
  saveBody: mutation(saveNoteBodyInputSchema, noteBodySchema, writes),
  count: query(countNotesInputSchema, z.bigint(), reads),
  mergeNotes: mutation(mergeNotesInputSchema, noteSchema, writes),
  newAssistantNote: mutation(assistantChatStartSchema, noteSchema, writes),
  assistantChats: query(assistantChatsInputSchema, assistantChatsSchema, reads),
  assistantContext: query(assistantContextInputSchema, assistantContextSchema, reads),
  suggestTransformField: mutation(transformSuggestionInputSchema, z.string(), writes),
  setMessageKind: mutation(setMessageKindInputSchema, chatMessageSchema, writes),
  answerQuestion: mutation(questionVersionInputSchema, replyRequestSchema, writes),
  noteWork: query(noteWorkInputSchema, noteWorkPageSchema, reads),
  noteSummaries: query(z.object({}), noteSummariesSchema, reads),
  ask: mutation(askInputSchema, askResultSchema, writes),
  replyVersion: query(replyVersionInputSchema, replyVersionSchema, reads),
  archivedItems: query(noteArchiveInputSchema, z.array(archivedNoteItemSchema), reads),
  setItemArchived: mutation(setNoteItemArchivedSchema, z.void(), writes),
  noteSelection: query(noteSelectionInputSchema, noteSelectionSchema, reads),
  updateNoteSelection: mutation(updateNoteSelectionSchema, noteSelectionSchema, writes),
  captureStudyEvidence: mutation(captureStudyEvidenceInputSchema, noteStudyInputSchema, writes),
  captureNoteContext: mutation(captureNoteContextSchema, runSelectionContextSchema, writes),
  inspectNoteContext: query(replySnapshotInputSchema, runSelectionContextSchema, reads),
  noteContext: query(replySnapshotInputSchema, runSelectionContextSchema, reads),
  replySnapshot: query(replySnapshotInputSchema, replySnapshotSchema, reads),
  createUntitledNote: mutation(createUntitledNoteInputSchema, noteSchema, writes),
  importNote: mutation(importNoteInputSchema, noteSchema, writes),
  requestTitle: mutation(replyRequestInputSchema, titleRequestSchema, writes),
  requestReply: mutation(replyRequestInputSchema, replyRequestSchema, writes),
  reanswer: mutation(reanswerInputSchema, replyRequestSchema, writes),
  convertMessage: mutation(convertMessageInputSchema, replyRequestSchema, writes),
  rewriteMessage: mutation(rewriteMessageInputSchema, replyRequestSchema, writes),
  message: query(messageIdInputSchema, chatMessageSchema, reads),
  thread: query(threadInputSchema, threadPageSchema, reads),
  postMessage: mutation(postMessageInputSchema, chatMessageSchema, writes),
  updateMessageDescription: mutation(
    updateMessageDescriptionInputSchema,
    chatMessageSchema,
    writes
  ),
  editMessage: mutation(editMessageInputSchema, chatMessageSchema, writes),
  deleteMessage: mutation(messageIdInputSchema, z.boolean(), writes),
  deleteMessageVersion: mutation(setActiveVersionInputSchema, chatMessageSchema, writes),
  setActiveVersion: mutation(setActiveVersionInputSchema, chatMessageSchema, writes),
  rename: mutation(renameNoteInputSchema, noteSchema, writes),
  assistantAsk: mutation(assistantAskInputSchema, askResultSchema, writes),
  noteAssistant: query(noteAssistantInputSchema, noteSchema, reads),
  assistantNote: query(assistantNoteInputSchema, noteSchema, reads),
  get: query(noteIdInputSchema, noteSchema, reads),
  messageVersionCitations: query(replyVersionInputSchema, messageVersionCitationsSchema, reads),
  list: query(notePageInputSchema, notePageSchema, reads),
  create: mutation(createNoteInputSchema, noteSchema, writes),
  noteDeletion: query(noteIdInputSchema, noteDeletionSchema, reads),
  retryNoteDeletion: mutation(noteIdInputSchema, noteDeletionSchema, writes),
  delete: mutation(noteIdInputSchema, noteDeletionSchema, writes)
};
