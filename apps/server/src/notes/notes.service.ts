import { Injectable } from '@nestjs/common';
import type {
  ApplyProposalInput,
  ArchivedNoteItem,
  AskInput,
  AskResult,
  AssistantAskInput,
  AssistantChatStart,
  AssistantChats,
  AssistantChatsInput,
  AssistantCompactionInput,
  AssistantCompactionPlan,
  AssistantContext,
  AssistantContextInput,
  AssistantMemory,
  AssistantNoteInput,
  AssistantToolIntent,
  AssistantToolReceipt,
  AssistantToolResult,
  CaptureNoteContext,
  CaptureStudyEvidenceInput,
  ChatMessage,
  ContentInput,
  ConvertMessageInput,
  CountNotesInput,
  CreateNoteInput,
  CreateUntitledNoteInput,
  EditMessageInput,
  ErrorKind,
  JsonValue,
  KeepProposalInput,
  MergeNotesInput,
  MessageId,
  MessageIdInput,
  MessageVersionCitations,
  Note,
  NoteArchiveInput,
  NoteAssistantInput,
  NoteBody,
  NoteBodyInput,
  NoteDeletion,
  NoteId,
  NoteIdInput,
  NoteMode,
  NotePage,
  NotePageInput,
  NoteSelection,
  NoteSelectionInput,
  NoteSummaries,
  NoteWorkInput,
  NoteWorkPage,
  PageTransformContext,
  PageVersionId,
  PendingReplyAttachment,
  PostMessageInput,
  ProjectId,
  ProposalOutcome,
  PublishReplyInput,
  PublishTitleInput,
  QuestionClassification,
  QuestionKind,
  QuestionVersionInput,
  ReanswerInput,
  RenameNoteInput,
  ReplyRequest,
  ReplyRequestInput,
  ReplySnapshot,
  ReplySnapshotInput,
  ReplyVersion,
  ReplyVersionInput,
  ResolvedContentInput,
  RewriteMessageInput,
  RunSelectionContext,
  SaveNoteBodyInput,
  SetActiveVersionInput,
  SetMessageKindInput,
  SetNoteItemArchived,
  SourceId,
  StudyNotesRequest,
  ThreadInput,
  ThreadPage,
  TitleRequest,
  TitleSnapshot,
  TitleSnapshotInput,
  TransformKey,
  TransformPublication,
  TransformRequest,
  TransformSnapshot,
  TransformSuggestionInput,
  UpdateMessageDescriptionInput,
  UpdateNoteSelection,
  VersionId,
  WorkflowEvent
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

export type NoteStudyEvidence = Extract<ContentInput, { kind: 'note' }>;

export type QuestionSnapshot = {
  text: string;
  manual: boolean;
  kind: QuestionKind | null;
  scheduled: boolean;
};

export type SectionTitleInput = { messageId: MessageId; expectedActiveVersionId: VersionId };

export type PublishSectionTitleInput = SectionTitleInput & { title: string };

export type SectionTitleSnapshot = {
  noteId: NoteId;
  text: string;
  title: string | null;
  requestEventIds: string[];
};

export type ReplyWakesInput = { sourceId: SourceId; after?: string; limit: number };

export type ReplyWake = {
  requestId: string;
  executionId: string;
  event: Extract<WorkflowEvent, { type: 'NoteGenerationRequested' }>;
  pendingAttachments: PendingReplyAttachment[];
};

export type RecordingMessageInput = {
  requestId: string;
  noteId: NoteId;
  sourceId: SourceId;
  projectId: ProjectId | null;
  durationMs: number;
};

export type NoteDeletionAttempt = { noteId: NoteId; attempt: number };

export type NoteDeletionSettlement = NoteDeletionAttempt & { errorKind: ErrorKind | null };

export type TransformSuggestionRequested = Extract<
  WorkflowEvent,
  { type: 'TransformSuggestionRequested' }
>;

@Injectable()
export class NotesService {
  body(input: NoteBodyInput): NoteBody {
    throw new Error('Not implemented');
  }

  saveBody(input: SaveNoteBodyInput): NoteBody {
    throw new Error('Not implemented');
  }

  count(input: CountNotesInput): bigint {
    throw new Error('Not implemented');
  }

  mergeNotes(input: MergeNotesInput): Promise<Note> {
    throw new Error('Not implemented');
  }

  newAssistantNote(input: AssistantChatStart): Note {
    throw new Error('Not implemented');
  }

  assistantChats(input: AssistantChatsInput): AssistantChats {
    throw new Error('Not implemented');
  }

  assistantContext(input: AssistantContextInput): AssistantContext {
    throw new Error('Not implemented');
  }

  suggestTransformField(input: TransformSuggestionInput): Promise<string> {
    throw new Error('Not implemented');
  }

  setMessageKind(input: SetMessageKindInput): ChatMessage {
    throw new Error('Not implemented');
  }

  answerQuestion(input: QuestionVersionInput): ReplyRequest {
    throw new Error('Not implemented');
  }

  noteWork(input: NoteWorkInput): NoteWorkPage {
    throw new Error('Not implemented');
  }

  noteSummaries(): NoteSummaries {
    throw new Error('Not implemented');
  }

  ask(input: AskInput): AskResult {
    throw new Error('Not implemented');
  }

  replyVersion(input: ReplyVersionInput): ReplyVersion {
    throw new Error('Not implemented');
  }

  archivedItems(input: NoteArchiveInput): ArchivedNoteItem[] {
    throw new Error('Not implemented');
  }

  setItemArchived(input: SetNoteItemArchived): void {
    throw new Error('Not implemented');
  }

  noteSelection(input: NoteSelectionInput): NoteSelection {
    throw new Error('Not implemented');
  }

  updateNoteSelection(input: UpdateNoteSelection): NoteSelection {
    throw new Error('Not implemented');
  }

  captureStudyEvidence(input: CaptureStudyEvidenceInput): NoteStudyEvidence {
    throw new Error('Not implemented');
  }

  captureNoteContext(input: CaptureNoteContext): RunSelectionContext {
    throw new Error('Not implemented');
  }

  inspectNoteContext(input: ReplySnapshotInput): RunSelectionContext {
    throw new Error('Not implemented');
  }

  noteContext(input: ReplySnapshotInput): RunSelectionContext {
    throw new Error('Not implemented');
  }

  replySnapshot(input: ReplySnapshotInput): ReplySnapshot {
    throw new Error('Not implemented');
  }

  createUntitledNote(input: CreateUntitledNoteInput): Note {
    throw new Error('Not implemented');
  }

  requestTitle(input: ReplyRequestInput): TitleRequest {
    throw new Error('Not implemented');
  }

  requestReply(input: ReplyRequestInput): ReplyRequest {
    throw new Error('Not implemented');
  }

  reanswer(input: ReanswerInput): ReplyRequest {
    throw new Error('Not implemented');
  }

  convertMessage(input: ConvertMessageInput): ReplyRequest {
    throw new Error('Not implemented');
  }

  rewriteMessage(input: RewriteMessageInput): ReplyRequest {
    throw new Error('Not implemented');
  }

  message(input: MessageIdInput): ChatMessage {
    throw new Error('Not implemented');
  }

  thread(input: ThreadInput): ThreadPage {
    throw new Error('Not implemented');
  }

  postMessage(input: PostMessageInput): ChatMessage {
    throw new Error('Not implemented');
  }

  updateMessageDescription(input: UpdateMessageDescriptionInput): ChatMessage {
    throw new Error('Not implemented');
  }

  editMessage(input: EditMessageInput): ChatMessage {
    throw new Error('Not implemented');
  }

  deleteMessage(input: MessageIdInput): boolean {
    throw new Error('Not implemented');
  }

  deleteMessageVersion(input: SetActiveVersionInput): ChatMessage {
    throw new Error('Not implemented');
  }

  setActiveVersion(input: SetActiveVersionInput): ChatMessage {
    throw new Error('Not implemented');
  }

  rename(input: RenameNoteInput): Note {
    throw new Error('Not implemented');
  }

  assistantAsk(input: AssistantAskInput): Promise<AskResult> {
    throw new Error('Not implemented');
  }

  noteAssistant(input: NoteAssistantInput): Note {
    throw new Error('Not implemented');
  }

  assistantNote(input: AssistantNoteInput): Note {
    throw new Error('Not implemented');
  }

  get(input: NoteIdInput): Note {
    throw new Error('Not implemented');
  }

  messageVersionCitations(input: ReplyVersionInput): MessageVersionCitations {
    throw new Error('Not implemented');
  }

  list(input: NotePageInput): NotePage {
    throw new Error('Not implemented');
  }

  create(input: CreateNoteInput): Note {
    throw new Error('Not implemented');
  }

  noteDeletion(input: NoteIdInput): NoteDeletion {
    throw new Error('Not implemented');
  }

  retryNoteDeletion(input: NoteIdInput): NoteDeletion {
    throw new Error('Not implemented');
  }

  delete(input: NoteIdInput): NoteDeletion {
    throw new Error('Not implemented');
  }

  ensureNote(input: CreateNoteInput): Note {
    throw new Error('Not implemented');
  }

  notebookNote(id: NoteId): Note {
    throw new Error('Not implemented');
  }

  noteMode(id: NoteId): NoteMode {
    throw new Error('Not implemented');
  }

  noteAssistantScope(id: NoteId): NoteId | null {
    throw new Error('Not implemented');
  }

  editNoteNote(noteId: NoteId, input: EditMessageInput): ChatMessage {
    throw new Error('Not implemented');
  }

  postRecordingMessage(input: RecordingMessageInput): MessageId {
    throw new Error('Not implemented');
  }

  questionSnapshot(input: QuestionVersionInput): QuestionSnapshot {
    throw new Error('Not implemented');
  }

  publishQuestion(input: QuestionVersionInput & QuestionClassification): Promise<void> {
    throw new Error('Not implemented');
  }

  sectionTitleSnapshot(input: SectionTitleInput): SectionTitleSnapshot {
    throw new Error('Not implemented');
  }

  publishSectionTitle(input: PublishSectionTitleInput): void {
    throw new Error('Not implemented');
  }

  titleSnapshot(input: TitleSnapshotInput): TitleSnapshot {
    throw new Error('Not implemented');
  }

  publishTitle(input: PublishTitleInput): TitleRequest {
    throw new Error('Not implemented');
  }

  requireReplySnapshot(input: ReplySnapshotInput): ReplySnapshot {
    throw new Error('Not implemented');
  }

  replyReadiness(input: ReplySnapshotInput): PendingReplyAttachment[] {
    throw new Error('Not implemented');
  }

  replyWakes(input: ReplyWakesInput): ReplyWake[] {
    throw new Error('Not implemented');
  }

  sealReplyAttachments(input: ReplySnapshotInput): ReplySnapshot {
    throw new Error('Not implemented');
  }

  failConversion(input: ReplyRequest): boolean {
    throw new Error('Not implemented');
  }

  abandonReply(input: ReplyRequest): boolean {
    throw new Error('Not implemented');
  }

  publishReply(input: PublishReplyInput): VersionId {
    throw new Error('Not implemented');
  }

  retainAssistantTool(input: AssistantToolIntent): AssistantToolReceipt {
    throw new Error('Not implemented');
  }

  completeAssistantTool(input: AssistantToolResult): JsonValue {
    throw new Error('Not implemented');
  }

  assistantCompactionPlan(input: AssistantCompactionInput): AssistantCompactionPlan {
    throw new Error('Not implemented');
  }

  assistantMemory(noteId: NoteId): AssistantMemory | null {
    throw new Error('Not implemented');
  }

  saveAssistantMemory(input: AssistantMemory): AssistantMemory {
    throw new Error('Not implemented');
  }

  noteDeletionExecutions(id: NoteId): string[] {
    throw new Error('Not implemented');
  }

  finishNoteDeletion(input: NoteDeletionAttempt): NoteDeletion {
    throw new Error('Not implemented');
  }

  failNoteDeletion(input: NoteDeletionSettlement): NoteDeletion {
    throw new Error('Not implemented');
  }

  requestTransformSuggestion(input: TransformSuggestionInput): TransformSuggestionRequested {
    throw new Error('Not implemented');
  }

  applyPageProposal(input: ApplyProposalInput): ProposalOutcome {
    throw new Error('Not implemented');
  }

  keepPageProposal(input: KeepProposalInput): ProposalOutcome {
    throw new Error('Not implemented');
  }

  requestPageTransform(input: TransformRequest): TransformSnapshot {
    throw new Error('Not implemented');
  }

  pageTransformContext(input: { requestId: string }): RunSelectionContext {
    throw new Error('Not implemented');
  }

  publishPageTransform(input: TransformPublication): PageVersionId {
    throw new Error('Not implemented');
  }

  retryPageTransform(input: { requestId: string; retryId: string }): TransformSnapshot {
    throw new Error('Not implemented');
  }

  generateStudyNotes(input: StudyNotesRequest): TransformSnapshot {
    throw new Error('Not implemented');
  }

  studyNotesContext(input: TransformKey): PageTransformContext {
    throw new Error('Not implemented');
  }

  publishStudyNotes(input: TransformPublication): PageVersionId {
    throw new Error('Not implemented');
  }

  createNoteInTransaction(tx: Transaction, input: CreateNoteInput): Note {
    throw new Error('Not implemented');
  }

  postMessageInTransaction(tx: Transaction, input: PostMessageInput): ChatMessage {
    throw new Error('Not implemented');
  }

  studyEvidenceInTransaction(
    tx: Transaction,
    input: NoteStudyEvidence,
    project?: ProjectId
  ): ResolvedContentInput {
    throw new Error('Not implemented');
  }

  validateBackup(tx: Transaction, requireRetired?: boolean): boolean {
    throw new Error('Not implemented');
  }
}
