/** @file Registers the operations exposed by Notes. */

import { defineService, useStore } from '@study/server';

import { AssistantScopeStore } from '#server/features/notes/store/assistant';
import { NoteModeStore } from '#server/features/notes/store/assistant';
import { AssistantCompactionStore } from '#server/features/notes/store/assistant-state';
import { RetainedNoteContextStore } from '#server/features/notes/store/context-retention';
import { NoteStore } from '#server/features/notes/store/index';
import { ReplyReadinessStore } from '#server/features/notes/store/reply-readiness';
import { ReplyWakeStore } from '#server/features/notes/store/reply-readiness';
import { NoteSelectionStore } from '#server/features/notes/store/selection';
import { NoteSummaryStore } from '#server/features/notes/store/sidebar-summary';
import { TitleStore } from '#server/features/notes/store/title';

import { abandonReply } from './abandon-reply.ts';
import { answerQuestion } from './answer-question.ts';
import { applyPageProposal } from './apply-page-proposal.ts';
import { archivedItems } from './archived-items.ts';
import { ask } from './ask.ts';
import { assistantAsk } from './assistant-ask.ts';
import { assistantChats } from './assistant-chats.ts';
import { loadAssistantContext } from './assistant-context.ts';
import { loadAssistantMemory } from './assistant-memory.ts';
import { assistantNote } from './assistant-note.ts';
import { body } from './body.ts';
import { captureNoteContext } from './capture-note-context.ts';
import { completeAssistantTool } from './complete-assistant-tool.ts';
import { convertMessage } from './convert-message.ts';
import { createNote } from './create-note.ts';
import { createUntitledNote } from './create-untitled-note.ts';
import { deleteMessageVersion } from './delete-message-version.ts';
import { deleteMessage } from './delete-message.ts';
import { deleteNote } from './delete-note.ts';
import { editMessage } from './edit-message.ts';
import { editNoteNote } from './edit-note-note.ts';
import { ensureNote } from './ensure-note.ts';
import { failConversion } from './fail-conversion.ts';
import { failNoteDeletion } from './fail-note-deletion.ts';
import { finishNoteDeletion } from './finish-note-deletion.ts';
import { generateStudyNotes } from './generate-study-notes.ts';
import { inspectReplySnapshot } from './inspect-reply-snapshot.ts';
import { keepPageProposal } from './keep-page-proposal.ts';
import { mergeNotes } from './merge.ts';
import { messageVersionCitations } from './message-version-citations.ts';
import { message } from './message.ts';
import { newAssistantNote } from './new-assistant-note.ts';
import { noteAssistant } from './note-assistant.ts';
import { noteContext } from './note-context.ts';
import { noteDeletionExecutions } from './note-deletion-executions.ts';
import { noteDeletion } from './note-deletion.ts';
import { noteGenerations } from './note-generations.ts';
import { noteWork } from './note-work.ts';
import { notebookNote } from './notebook-note.ts';
import { pageTransformContext } from './page-transform-context.ts';
import { postMessage } from './post-message.ts';
import { postRecordingMessage } from './post-recording-message.ts';
import { publishPageTransform } from './publish-page-transform.ts';
import { publishQuestion } from './publish-question.ts';
import { publishReply } from './publish-reply.ts';
import { publishSectionTitle } from './publish-section-title.ts';
import { publishStudyNotes } from './publish-study-notes.ts';
import { publishTitle } from './publish-title.ts';
import { questionSnapshot } from './question-snapshot.ts';
import { paginateNotes } from './read-notes.ts';
import { reanswer } from './reanswer.ts';
import { renameNote } from './rename-note.ts';
import { replySnapshot } from './reply-snapshot.ts';
import { replyVersion } from './reply-version.ts';
import { requestPageTransform } from './request-page-transform.ts';
import { requestReply } from './request-reply.ts';
import { requestTitle } from './request-title.ts';
import { requestTransformSuggestion } from './request-transform-suggestion.ts';
import { retainAssistantTool } from './retain-assistant-tool.ts';
import { retryNoteDeletion } from './retry-note-deletion.ts';
import { retryPageTransform } from './retry-page-transform.ts';
import { rewriteMessage } from './rewrite-message.ts';
import { saveAssistantMemory } from './save-assistant-memory.ts';
import { saveBody } from './save-body.ts';
import { sealReplyAttachments } from './seal-reply-attachments.ts';
import { sectionTitleSnapshot } from './section-title-snapshot.ts';
import { setActiveVersion } from './set-active-version.ts';
import { setItemArchived } from './set-item-archived.ts';
import { setMessageKind } from './set-message-kind.ts';
import { captureStudyEvidence } from './study-evidence.ts';
import { readStudyNotesContext } from './study-notes-context.ts';
import { thread } from './thread.ts';
import { updateMessageDescription } from './update-message-description.ts';
import { updateNoteSelection } from './update-note-selection.ts';

export const Notes = defineService('study/Notes', function* () {
  const compaction = yield* useStore(AssistantCompactionStore);
  const notes = yield* useStore(NoteStore);
  const retainedContexts = yield* useStore(RetainedNoteContextStore);
  const scopes = yield* useStore(AssistantScopeStore);
  const modes = yield* useStore(NoteModeStore);
  const selections = yield* useStore(NoteSelectionStore);
  const summaries = yield* useStore(NoteSummaryStore);
  const replyReadiness = yield* useStore(ReplyReadinessStore);
  const replyWakes = yield* useStore(ReplyWakeStore);
  const titles = yield* useStore(TitleStore);

  return {
    abandonReply,
    answerQuestion,
    applyPageProposal,
    archivedItems,
    ask,
    assistantAsk,
    assistantChats,
    assistantCompactionPlan: compaction.assistantCompaction,
    assistantContext: yield* loadAssistantContext,
    assistantMemory: yield* loadAssistantMemory,
    assistantNote,
    body,
    captureNoteContext,
    captureStudyEvidence,
    completeAssistantTool,
    convertMessage,
    count: notes.count,
    createNote,
    createUntitledNote,
    deleteMessage,
    deleteMessageVersion,
    deleteNote,
    editMessage,
    editNoteNote,
    ensureNote,
    failConversion,
    failNoteDeletion,
    findNote: notes.findNote,
    finishNoteDeletion,
    generateStudyNotes,
    inspectNoteContext: retainedContexts.retainedNoteContext,
    inspectReplySnapshot,
    keepPageProposal,
    mergeNotes,
    message,
    messageVersionCitations,
    newAssistantNote,
    note: notes.note,
    noteAssistant,
    noteAssistantScope: scopes.findAssistantScope,
    notebookNote,
    noteContext,
    noteDeletion,
    noteDeletionExecutions,
    noteGenerations,
    noteMode: modes.noteMode,
    notes: paginateNotes(notes.notes),
    noteSelection: selections.noteSelection,
    noteSummaries: summaries.noteSummary,
    noteWork,
    pageTransformContext,
    postMessage,
    postRecordingMessage,
    publishPageTransform,
    publishQuestion,
    publishReply,
    publishSectionTitle,
    publishStudyNotes,
    publishTitle,
    questionSnapshot,
    reanswer,
    renameNote,
    replyReadiness: replyReadiness.replyReadiness,
    replySnapshot,
    replyVersion,
    replyWakes: replyWakes.replyWakes,
    requestPageTransform,
    requestReply,
    requestTitle,
    requestTransformSuggestion,
    retainAssistantTool,
    retryNoteDeletion,
    retryPageTransform,
    rewriteMessage,
    saveAssistantMemory,
    saveBody,
    sealReplyAttachments,
    sectionTitleSnapshot,
    setActiveVersion,
    setItemArchived,
    setMessageKind,
    studyNotesContext: readStudyNotesContext,
    thread,
    titleSnapshot: titles.titleSnapshot,
    updateMessageDescription,
    updateNoteSelection
  };
});
