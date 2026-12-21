import { RequiresAccount } from '#core/ai';
import { Contract, Input, Signal } from '#core/rpc';
import type { ContractImplementation, ContractInput } from '#core/rpc';

import { NotesService } from './notes.service.ts';

type NotesInput<K extends keyof ContractImplementation<'notes'>> = ContractInput<'notes', K>;

@Contract('notes')
export class NotesController implements ContractImplementation<'notes'> {
  constructor(private readonly notes: NotesService) {}

  body(@Input() input: NotesInput<'body'>) {
    return this.notes.body(input);
  }

  saveBody(@Input() input: NotesInput<'saveBody'>) {
    return this.notes.saveBody(input);
  }

  count(@Input() input: NotesInput<'count'>) {
    return this.notes.count(input);
  }

  @RequiresAccount()
  mergeNotes(@Input() input: NotesInput<'mergeNotes'>) {
    return this.notes.mergeNotes(input);
  }

  newAssistantNote(@Input() input: NotesInput<'newAssistantNote'>) {
    return this.notes.newAssistantNote(input);
  }

  assistantChats(@Input() input: NotesInput<'assistantChats'>) {
    return this.notes.assistantChats(input);
  }

  assistantContext(@Input() input: NotesInput<'assistantContext'>) {
    return this.notes.assistantContext(input);
  }

  @RequiresAccount('tiny')
  suggestTransformField(@Input() input: NotesInput<'suggestTransformField'>) {
    return this.notes.suggestTransformField(input);
  }

  setMessageKind(@Input() input: NotesInput<'setMessageKind'>) {
    return this.notes.setMessageKind(input);
  }

  @RequiresAccount()
  answerQuestion(@Input() input: NotesInput<'answerQuestion'>) {
    return this.notes.answerQuestion(input);
  }

  noteWork(@Input() input: NotesInput<'noteWork'>) {
    return this.notes.noteWork(input);
  }

  noteSummaries() {
    return this.notes.noteSummaries();
  }

  @RequiresAccount('smart')
  ask(@Input() input: NotesInput<'ask'>) {
    return this.notes.ask(input);
  }

  replyVersion(@Input() input: NotesInput<'replyVersion'>) {
    return this.notes.replyVersion(input);
  }

  archivedItems(@Input() input: NotesInput<'archivedItems'>) {
    return this.notes.archivedItems(input);
  }

  setItemArchived(@Input() input: NotesInput<'setItemArchived'>) {
    return this.notes.setItemArchived(input);
  }

  noteSelection(@Input() input: NotesInput<'noteSelection'>) {
    return this.notes.noteSelection(input);
  }

  updateNoteSelection(@Input() input: NotesInput<'updateNoteSelection'>) {
    return this.notes.updateNoteSelection(input);
  }

  captureStudyEvidence(@Input() input: NotesInput<'captureStudyEvidence'>) {
    return this.notes.captureStudyEvidence(input);
  }

  captureNoteContext(@Input() input: NotesInput<'captureNoteContext'>) {
    return this.notes.captureNoteContext(input);
  }

  inspectNoteContext(@Input() input: NotesInput<'inspectNoteContext'>) {
    return this.notes.inspectNoteContext(input);
  }

  noteContext(@Input() input: NotesInput<'noteContext'>) {
    return this.notes.noteContext(input);
  }

  replySnapshot(@Input() input: NotesInput<'replySnapshot'>) {
    return this.notes.replySnapshot(input);
  }

  createUntitledNote(@Input() input: NotesInput<'createUntitledNote'>) {
    return this.notes.createUntitledNote(input);
  }

  importNote(@Input() input: NotesInput<'importNote'>, @Signal() signal?: AbortSignal) {
    return this.notes.importNote(input, signal);
  }

  @RequiresAccount('tiny')
  requestTitle(@Input() input: NotesInput<'requestTitle'>) {
    return this.notes.requestTitle(input);
  }

  @RequiresAccount()
  requestReply(@Input() input: NotesInput<'requestReply'>) {
    return this.notes.requestReply(input);
  }

  @RequiresAccount()
  reanswer(@Input() input: NotesInput<'reanswer'>) {
    return this.notes.reanswer(input);
  }

  @RequiresAccount('tiny')
  convertMessage(@Input() input: NotesInput<'convertMessage'>) {
    return this.notes.convertMessage(input);
  }

  @RequiresAccount()
  rewriteMessage(@Input() input: NotesInput<'rewriteMessage'>) {
    return this.notes.rewriteMessage(input);
  }

  message(@Input() input: NotesInput<'message'>) {
    return this.notes.message(input);
  }

  thread(@Input() input: NotesInput<'thread'>) {
    return this.notes.thread(input);
  }

  postMessage(@Input() input: NotesInput<'postMessage'>) {
    return this.notes.postMessage(input);
  }

  updateMessageDescription(@Input() input: NotesInput<'updateMessageDescription'>) {
    return this.notes.updateMessageDescription(input);
  }

  editMessage(@Input() input: NotesInput<'editMessage'>) {
    return this.notes.editMessage(input);
  }

  deleteMessage(@Input() input: NotesInput<'deleteMessage'>) {
    return this.notes.deleteMessage(input);
  }

  deleteMessageVersion(@Input() input: NotesInput<'deleteMessageVersion'>) {
    return this.notes.deleteMessageVersion(input);
  }

  setActiveVersion(@Input() input: NotesInput<'setActiveVersion'>) {
    return this.notes.setActiveVersion(input);
  }

  rename(@Input() input: NotesInput<'rename'>) {
    return this.notes.rename(input);
  }

  @RequiresAccount('smart')
  assistantAsk(@Input() input: NotesInput<'assistantAsk'>) {
    return this.notes.assistantAsk(input);
  }

  noteAssistant(@Input() input: NotesInput<'noteAssistant'>) {
    return this.notes.noteAssistant(input);
  }

  assistantNote(@Input() input: NotesInput<'assistantNote'>) {
    return this.notes.assistantNote(input);
  }

  get(@Input() input: NotesInput<'get'>) {
    return this.notes.get(input);
  }

  messageVersionCitations(@Input() input: NotesInput<'messageVersionCitations'>) {
    return this.notes.messageVersionCitations(input);
  }

  list(@Input() input: NotesInput<'list'>) {
    return this.notes.list(input);
  }

  create(@Input() input: NotesInput<'create'>) {
    return this.notes.create(input);
  }

  noteDeletion(@Input() input: NotesInput<'noteDeletion'>) {
    return this.notes.noteDeletion(input);
  }

  retryNoteDeletion(@Input() input: NotesInput<'retryNoteDeletion'>) {
    return this.notes.retryNoteDeletion(input);
  }

  delete(@Input() input: NotesInput<'delete'>) {
    return this.notes.delete(input);
  }
}
