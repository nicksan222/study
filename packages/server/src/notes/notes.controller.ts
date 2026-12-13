import { RequiresAccount } from '#core/ai/requires-account.guard';
import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation, ContractInput } from '#core/rpc/contract.decorator';

import { NotesService } from './notes.service.ts';

type Input<K extends keyof ContractImplementation<'notes'>> = ContractInput<'notes', K>;

@Contract('notes')
export class NotesController implements ContractImplementation<'notes'> {
  constructor(private readonly notes: NotesService) {}

  body(input: Input<'body'>) {
    return this.notes.body(input);
  }

  saveBody(input: Input<'saveBody'>) {
    return this.notes.saveBody(input);
  }

  count(input: Input<'count'>) {
    return this.notes.count(input);
  }

  @RequiresAccount()
  mergeNotes(input: Input<'mergeNotes'>) {
    return this.notes.mergeNotes(input);
  }

  newAssistantNote(input: Input<'newAssistantNote'>) {
    return this.notes.newAssistantNote(input);
  }

  assistantChats(input: Input<'assistantChats'>) {
    return this.notes.assistantChats(input);
  }

  assistantContext(input: Input<'assistantContext'>) {
    return this.notes.assistantContext(input);
  }

  @RequiresAccount('tiny')
  suggestTransformField(input: Input<'suggestTransformField'>) {
    return this.notes.suggestTransformField(input);
  }

  setMessageKind(input: Input<'setMessageKind'>) {
    return this.notes.setMessageKind(input);
  }

  @RequiresAccount()
  answerQuestion(input: Input<'answerQuestion'>) {
    return this.notes.answerQuestion(input);
  }

  noteWork(input: Input<'noteWork'>) {
    return this.notes.noteWork(input);
  }

  noteSummaries() {
    return this.notes.noteSummaries();
  }

  @RequiresAccount('smart')
  ask(input: Input<'ask'>) {
    return this.notes.ask(input);
  }

  replyVersion(input: Input<'replyVersion'>) {
    return this.notes.replyVersion(input);
  }

  archivedItems(input: Input<'archivedItems'>) {
    return this.notes.archivedItems(input);
  }

  setItemArchived(input: Input<'setItemArchived'>) {
    return this.notes.setItemArchived(input);
  }

  noteSelection(input: Input<'noteSelection'>) {
    return this.notes.noteSelection(input);
  }

  updateNoteSelection(input: Input<'updateNoteSelection'>) {
    return this.notes.updateNoteSelection(input);
  }

  captureStudyEvidence(input: Input<'captureStudyEvidence'>) {
    return this.notes.captureStudyEvidence(input);
  }

  captureNoteContext(input: Input<'captureNoteContext'>) {
    return this.notes.captureNoteContext(input);
  }

  inspectNoteContext(input: Input<'inspectNoteContext'>) {
    return this.notes.inspectNoteContext(input);
  }

  noteContext(input: Input<'noteContext'>) {
    return this.notes.noteContext(input);
  }

  replySnapshot(input: Input<'replySnapshot'>) {
    return this.notes.replySnapshot(input);
  }

  createUntitledNote(input: Input<'createUntitledNote'>) {
    return this.notes.createUntitledNote(input);
  }

  @RequiresAccount('tiny')
  requestTitle(input: Input<'requestTitle'>) {
    return this.notes.requestTitle(input);
  }

  @RequiresAccount()
  requestReply(input: Input<'requestReply'>) {
    return this.notes.requestReply(input);
  }

  @RequiresAccount()
  reanswer(input: Input<'reanswer'>) {
    return this.notes.reanswer(input);
  }

  @RequiresAccount('tiny')
  convertMessage(input: Input<'convertMessage'>) {
    return this.notes.convertMessage(input);
  }

  @RequiresAccount()
  rewriteMessage(input: Input<'rewriteMessage'>) {
    return this.notes.rewriteMessage(input);
  }

  message(input: Input<'message'>) {
    return this.notes.message(input);
  }

  thread(input: Input<'thread'>) {
    return this.notes.thread(input);
  }

  postMessage(input: Input<'postMessage'>) {
    return this.notes.postMessage(input);
  }

  updateMessageDescription(input: Input<'updateMessageDescription'>) {
    return this.notes.updateMessageDescription(input);
  }

  editMessage(input: Input<'editMessage'>) {
    return this.notes.editMessage(input);
  }

  deleteMessage(input: Input<'deleteMessage'>) {
    return this.notes.deleteMessage(input);
  }

  deleteMessageVersion(input: Input<'deleteMessageVersion'>) {
    return this.notes.deleteMessageVersion(input);
  }

  setActiveVersion(input: Input<'setActiveVersion'>) {
    return this.notes.setActiveVersion(input);
  }

  rename(input: Input<'rename'>) {
    return this.notes.rename(input);
  }

  @RequiresAccount('smart')
  assistantAsk(input: Input<'assistantAsk'>) {
    return this.notes.assistantAsk(input);
  }

  noteAssistant(input: Input<'noteAssistant'>) {
    return this.notes.noteAssistant(input);
  }

  assistantNote(input: Input<'assistantNote'>) {
    return this.notes.assistantNote(input);
  }

  get(input: Input<'get'>) {
    return this.notes.get(input);
  }

  messageVersionCitations(input: Input<'messageVersionCitations'>) {
    return this.notes.messageVersionCitations(input);
  }

  list(input: Input<'list'>) {
    return this.notes.list(input);
  }

  create(input: Input<'create'>) {
    return this.notes.create(input);
  }

  noteDeletion(input: Input<'noteDeletion'>) {
    return this.notes.noteDeletion(input);
  }

  retryNoteDeletion(input: Input<'retryNoteDeletion'>) {
    return this.notes.retryNoteDeletion(input);
  }

  delete(input: Input<'delete'>) {
    return this.notes.delete(input);
  }
}
