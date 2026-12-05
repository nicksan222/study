import { RequiresAccount } from '#core/ai/requires-account.guard';
import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';

import type { AssistantChatsInput } from './dto/assistant-chats.dto.ts';
import type {
  AssistantAskInput,
  AssistantChatStart,
  AssistantContextInput,
  AssistantNoteInput,
  NoteAssistantInput
} from './dto/assistant-inputs.dto.ts';
import type {
  ConvertMessageInput,
  EditMessageInput,
  MessageIdInput,
  PostMessageInput,
  QuestionVersionInput,
  ReanswerInput,
  ReplyVersionInput,
  RewriteMessageInput,
  SetActiveVersionInput,
  SetMessageKindInput,
  UpdateMessageDescriptionInput
} from './dto/message-inputs.dto.ts';
import type { NoteArchiveInput, SetNoteItemArchived } from './dto/note-archive.dto.ts';
import type {
  CaptureStudyEvidenceInput,
  CountNotesInput,
  CreateNoteInput,
  CreateUntitledNoteInput,
  MergeNotesInput,
  NoteBodyInput,
  NoteIdInput,
  RenameNoteInput,
  SaveNoteBodyInput
} from './dto/note-inputs.dto.ts';
import type { NotePageInput } from './dto/note-page.dto.ts';
import type {
  CaptureNoteContext,
  NoteSelectionInput,
  UpdateNoteSelection
} from './dto/note-selection.dto.ts';
import type { NoteWorkInput } from './dto/note-work.dto.ts';
import type { AskInput, ReplyRequestInput, ReplySnapshotInput } from './dto/reply-inputs.dto.ts';
import type { TransformSuggestionInput } from './dto/suggest-transform-field.dto.ts';
import type { ThreadInput } from './dto/thread-page.dto.ts';
import { NotesService } from './notes.service.ts';

@Contract('notes')
export class NotesController implements ContractImplementation<'notes'> {
  constructor(private readonly notes: NotesService) {}

  body(input: NoteBodyInput) {
    return this.notes.body(input);
  }

  saveBody(input: SaveNoteBodyInput) {
    return this.notes.saveBody(input);
  }

  count(input: CountNotesInput) {
    return this.notes.count(input);
  }

  @RequiresAccount()
  mergeNotes(input: MergeNotesInput) {
    return this.notes.mergeNotes(input);
  }

  newAssistantNote(input: AssistantChatStart) {
    return this.notes.newAssistantNote(input);
  }

  assistantChats(input: AssistantChatsInput) {
    return this.notes.assistantChats(input);
  }

  assistantContext(input: AssistantContextInput) {
    return this.notes.assistantContext(input);
  }

  @RequiresAccount()
  suggestTransformField(input: TransformSuggestionInput) {
    return this.notes.suggestTransformField(input);
  }

  setMessageKind(input: SetMessageKindInput) {
    return this.notes.setMessageKind(input);
  }

  @RequiresAccount()
  answerQuestion(input: QuestionVersionInput) {
    return this.notes.answerQuestion(input);
  }

  noteWork(input: NoteWorkInput) {
    return this.notes.noteWork(input);
  }

  noteSummaries() {
    return this.notes.noteSummaries();
  }

  @RequiresAccount()
  ask(input: AskInput) {
    return this.notes.ask(input);
  }

  replyVersion(input: ReplyVersionInput) {
    return this.notes.replyVersion(input);
  }

  archivedItems(input: NoteArchiveInput) {
    return this.notes.archivedItems(input);
  }

  setItemArchived(input: SetNoteItemArchived) {
    this.notes.setItemArchived(input);
  }

  noteSelection(input: NoteSelectionInput) {
    return this.notes.noteSelection(input);
  }

  updateNoteSelection(input: UpdateNoteSelection) {
    return this.notes.updateNoteSelection(input);
  }

  captureStudyEvidence(input: CaptureStudyEvidenceInput) {
    return this.notes.captureStudyEvidence(input);
  }

  captureNoteContext(input: CaptureNoteContext) {
    return this.notes.captureNoteContext(input);
  }

  inspectNoteContext(input: ReplySnapshotInput) {
    return this.notes.inspectNoteContext(input);
  }

  noteContext(input: ReplySnapshotInput) {
    return this.notes.noteContext(input);
  }

  replySnapshot(input: ReplySnapshotInput) {
    return this.notes.replySnapshot(input);
  }

  createUntitledNote(input: CreateUntitledNoteInput) {
    return this.notes.createUntitledNote(input);
  }

  @RequiresAccount()
  requestTitle(input: ReplyRequestInput) {
    return this.notes.requestTitle(input);
  }

  @RequiresAccount()
  requestReply(input: ReplyRequestInput) {
    return this.notes.requestReply(input);
  }

  @RequiresAccount()
  reanswer(input: ReanswerInput) {
    return this.notes.reanswer(input);
  }

  @RequiresAccount()
  convertMessage(input: ConvertMessageInput) {
    return this.notes.convertMessage(input);
  }

  @RequiresAccount()
  rewriteMessage(input: RewriteMessageInput) {
    return this.notes.rewriteMessage(input);
  }

  message(input: MessageIdInput) {
    return this.notes.message(input);
  }

  thread(input: ThreadInput) {
    return this.notes.thread(input);
  }

  postMessage(input: PostMessageInput) {
    return this.notes.postMessage(input);
  }

  updateMessageDescription(input: UpdateMessageDescriptionInput) {
    return this.notes.updateMessageDescription(input);
  }

  editMessage(input: EditMessageInput) {
    return this.notes.editMessage(input);
  }

  deleteMessage(input: MessageIdInput) {
    return this.notes.deleteMessage(input);
  }

  deleteMessageVersion(input: SetActiveVersionInput) {
    return this.notes.deleteMessageVersion(input);
  }

  setActiveVersion(input: SetActiveVersionInput) {
    return this.notes.setActiveVersion(input);
  }

  rename(input: RenameNoteInput) {
    return this.notes.rename(input);
  }

  @RequiresAccount()
  assistantAsk(input: AssistantAskInput) {
    return this.notes.assistantAsk(input);
  }

  noteAssistant(input: NoteAssistantInput) {
    return this.notes.noteAssistant(input);
  }

  assistantNote(input: AssistantNoteInput) {
    return this.notes.assistantNote(input);
  }

  get(input: NoteIdInput) {
    return this.notes.get(input);
  }

  messageVersionCitations(input: ReplyVersionInput) {
    return this.notes.messageVersionCitations(input);
  }

  list(input: NotePageInput) {
    return this.notes.list(input);
  }

  create(input: CreateNoteInput) {
    return this.notes.create(input);
  }

  noteDeletion(input: NoteIdInput) {
    return this.notes.noteDeletion(input);
  }

  retryNoteDeletion(input: NoteIdInput) {
    return this.notes.retryNoteDeletion(input);
  }

  delete(input: NoteIdInput) {
    return this.notes.delete(input);
  }
}
