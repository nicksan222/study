export type { Contract } from './contract.ts';
export { contract } from './contract.ts';
export type { ErrorKind, Failure } from './errors.ts';
export {
  encodeFailure,
  errorKinds,
  errorKindSchema,
  failureSchema,
  isFailure,
  isRetryable,
  needsSetup,
  StudyError
} from './errors.ts';
export type {
  ChunkId,
  ContentSnapshotId,
  MatchingDefinitionId,
  MatchingTermId,
  MaterialCardId,
  MaterialId,
  MaterialVersionId,
  MessageId,
  NoteId,
  PageAnnotationId,
  PageId,
  PageVersionId,
  PartId,
  ProjectId,
  QuizAttemptId,
  QuizChoiceId,
  QuizOrderingItemId,
  QuizQuestionId,
  RecordingId,
  SourceId,
  VersionId
} from './ids.ts';
export {
  contentSnapshotIdSchema,
  identifyMatchingPair,
  materialCardIdSchema,
  materialIdSchema,
  materialVersionIdSchema,
  matchingDefinitionIdSchema,
  matchingTermIdSchema,
  messageIdSchema,
  noteIdSchema,
  pageAnnotationIdSchema,
  pageIdSchema,
  pageVersionIdSchema,
  partIdSchema,
  projectIdSchema,
  quizAttemptIdSchema,
  quizChoiceIdSchema,
  quizOrderingItemIdSchema,
  quizQuestionIdSchema,
  recordingIdSchema,
  sourceIdSchema,
  versionIdSchema
} from './ids.ts';
export type { ContentInput, ResolvedContentInput } from './inputs.ts';
export {
  contentInputKey,
  contentInputSchema,
  contentRangeSchema,
  documentInputSchema,
  noteStudyInputSchema,
  resolvedContentInputSchema
} from './inputs.ts';
export type {
  IntegrationImportKey,
  IntegrationImportsInput,
  PreviewIntegrationInput,
  StartIntegrationImportInput
} from './integrations/dto/integration-inputs.dto.ts';
export {
  integrationImportKeySchema,
  integrationImportsInputSchema,
  previewIntegrationInputSchema,
  providersInputSchema,
  startIntegrationImportSchema
} from './integrations/dto/integration-inputs.dto.ts';
export type {
  IntegrationImport,
  IntegrationImportId,
  IntegrationImportItem
} from './integrations/entities/integration-import.entity.ts';
export {
  integrationImportIdSchema,
  integrationImportItemSchema,
  integrationImportSchema
} from './integrations/entities/integration-import.entity.ts';
export type {
  IntegrationFile,
  IntegrationInput,
  IntegrationNote,
  IntegrationPlan,
  IntegrationWarning
} from './integrations/entities/integration-plan.entity.ts';
export {
  integrationFileSchema,
  integrationInputSchema,
  integrationNoteSchema,
  integrationPlanSchema,
  integrationWarningSchema,
  MAX_INTEGRATION_BYTES
} from './integrations/entities/integration-plan.entity.ts';
export type { IntegrationProvider } from './integrations/entities/integration-provider.entity.ts';
export {
  integrationProviderIdSchema,
  integrationProviderSchema
} from './integrations/entities/integration-provider.entity.ts';
export type { AttemptsInput, AttemptsPage } from './learning/dto/attempts-page.dto.ts';
export { attemptsInputSchema, attemptsPageSchema } from './learning/dto/attempts-page.dto.ts';
export type { CardInput, ReviewCardInput } from './learning/dto/card-inputs.dto.ts';
export { cardInputSchema, reviewCardInputSchema } from './learning/dto/card-inputs.dto.ts';
export type { DueCardsInput, DueCardsPage } from './learning/dto/due-cards-page.dto.ts';
export { dueCardsInputSchema, dueCardsPageSchema } from './learning/dto/due-cards-page.dto.ts';
export type {
  AnswerPracticeQuestionInput,
  PracticeInput,
  PublishPracticeSlotInput,
  RetryPracticeQuestionInput,
  StartPracticeInput
} from './learning/dto/practice-inputs.dto.ts';
export {
  answerPracticeQuestionInputSchema,
  practiceInputSchema,
  publishPracticeSlotInputSchema,
  retryPracticeQuestionInputSchema,
  startPracticeInputSchema
} from './learning/dto/practice-inputs.dto.ts';
export type {
  AnswerQuestionInput,
  AttemptInput,
  PublishGradeInput,
  StartQuizInput
} from './learning/dto/quiz-inputs.dto.ts';
export {
  answerQuestionInputSchema,
  attemptInputSchema,
  publishGradeInputSchema,
  startQuizInputSchema
} from './learning/dto/quiz-inputs.dto.ts';
export type {
  ReviewHistoryInput,
  ReviewHistoryPage
} from './learning/dto/review-history-page.dto.ts';
export {
  reviewHistoryInputSchema,
  reviewHistoryPageSchema
} from './learning/dto/review-history-page.dto.ts';
export type {
  MaterialProgressInput,
  StudySummaryInput
} from './learning/dto/study-progress-inputs.dto.ts';
export {
  materialProgressInputSchema,
  studySummaryInputSchema
} from './learning/dto/study-progress-inputs.dto.ts';
export type {
  CardReview,
  CardSchedule,
  DueCard,
  FlashcardSnapshot,
  ReviewedCard,
  ReviewHistoryItem
} from './learning/entities/flashcard.entity.ts';
export {
  cardReviewSchema,
  cardScheduleSchema,
  dueCardSchema,
  flashcardSnapshotSchema,
  reviewedCardSchema,
  reviewHistoryItemSchema
} from './learning/entities/flashcard.entity.ts';
export type { LearningRating, LearningVerdict } from './learning/entities/learning.entity.ts';
export {
  learningIdSchema,
  learningRatingSchema,
  learningTimeSchema,
  learningVerdictSchema
} from './learning/entities/learning.entity.ts';
export type { Practice, PracticeSlot } from './learning/entities/practice.entity.ts';
export { practiceSchema, practiceSlotSchema } from './learning/entities/practice.entity.ts';
export type {
  MatchingAssociations,
  OrderingAnswer,
  QuizAnswer
} from './learning/entities/quiz-answer.entity.ts';
export {
  matchingAnswerSchema,
  matchingAssociationsSchema,
  orderingAnswerJsonSchema,
  orderingAnswerSchema,
  quizAnswerSchema
} from './learning/entities/quiz-answer.entity.ts';
export type {
  AttemptSummary,
  GradingSnapshot,
  QuizAttempt,
  QuizAttemptCompleted,
  QuizAttemptCompletedQuestion,
  QuizAttemptInProgress,
  QuizAttemptRow
} from './learning/entities/quiz-attempt.entity.ts';
export {
  attemptSummarySchema,
  gradingSnapshotSchema,
  quizAttemptCompletedSchema,
  quizAttemptInProgressSchema,
  quizAttemptRowSchema,
  quizAttemptSchema
} from './learning/entities/quiz-attempt.entity.ts';
export type { MaterialProgress, StudySummary } from './learning/entities/study-progress.entity.ts';
export {
  materialProgressSchema,
  studySummarySchema
} from './learning/entities/study-progress.entity.ts';
export type { JsonValue } from './json.ts';
export type { MatchingPairs } from './materials/entities/matching-pair.entity.ts';
export { matchingPairsSchema } from './materials/entities/matching-pair.entity.ts';
export type {
  AttachMaterialInput,
  CreateMaterialInput,
  CreateMaterialVersionInput,
  SetMaterialCitationsInput
} from './materials/dto/create-material.dto.ts';
export {
  attachInputSchema,
  createInputSchema,
  createMaterialInputSchema,
  createMaterialVersionInputSchema,
  createVersionInputSchema,
  setCitationsInputSchema
} from './materials/dto/create-material.dto.ts';
export type {
  MaterialDeletionKey,
  RequestMaterialDeletion
} from './materials/dto/delete-material.dto.ts';
export {
  materialDeletionKeySchema,
  requestMaterialDeletionSchema
} from './materials/dto/delete-material.dto.ts';
export type { ExportMaterialVersionInput } from './materials/dto/export-material-version.dto.ts';
export { exportMaterialVersionInputSchema } from './materials/dto/export-material-version.dto.ts';
export type {
  MaterialCitationsInput,
  MaterialCountInput,
  MaterialInput,
  MaterialsInput,
  MaterialVersionInput,
  MaterialVersionsInput
} from './materials/dto/get-material.dto.ts';
export {
  archiveInputSchema,
  citationsInputSchema,
  countInputSchema as materialCountInputSchema,
  materialInputSchema,
  materialsInputSchema,
  materialVersionInputSchema,
  materialVersionsInputSchema,
  publishVersionInputSchema,
  unarchiveInputSchema
} from './materials/dto/get-material.dto.ts';
export type {
  HistoryOperationKey,
  RequestHistoryPrune
} from './materials/dto/prune-history.dto.ts';
export {
  historyOperationKeySchema,
  requestHistoryPruneSchema
} from './materials/dto/prune-history.dto.ts';
export type {
  ActiveMaterialGenerationsInput,
  MaterialGenerationInput,
  MaterialGenerationKey,
  RetryMaterialGenerationInput
} from './materials/dto/request-material-generation.dto.ts';
export {
  activeMaterialGenerationsInputSchema,
  materialGenerationInputSchema,
  materialGenerationKeySchema,
  requestMaterialGenerationInputSchema,
  retryMaterialGenerationInputSchema
} from './materials/dto/request-material-generation.dto.ts';
export type { WrittenExamInput } from './materials/dto/take-written-exam.dto.ts';
export { writtenExamInputSchema } from './materials/dto/take-written-exam.dto.ts';
export type { MaterialCitation } from './materials/entities/material-citation.entity.ts';
export {
  citationMarkerSchema,
  materialCitationSchema
} from './materials/entities/material-citation.entity.ts';
export type {
  MaterialContentInput,
  MaterialQuestionInput
} from './materials/entities/material-content.entity.ts';
export {
  isTextQuestionKind,
  materialContentInputSchema,
  materialFlashcardsContentInputSchema,
  materialQuestionInputSchema,
  materialQuizContentInputSchema,
  materialTitleSchema
} from './materials/entities/material-content.entity.ts';
export type {
  MaterialDeletion,
  MaterialDeletionPreview
} from './materials/entities/material-deletion.entity.ts';
export {
  materialDeletionPreviewSchema,
  materialDeletionSchema
} from './materials/entities/material-deletion.entity.ts';
export type {
  MaterialGeneration,
  MaterialGenerationPayload,
  MaterialGenerationPublication,
  MaterialGenerationSnapshot,
  QuizGenerationConfig
} from './materials/entities/material-generation.entity.ts';
export {
  materialGenerationKindSchema,
  materialGenerationPayloadSchema,
  materialGenerationPublicationSchema,
  materialGenerationSchema,
  materialGenerationSnapshotSchema,
  quizGenerationConfigSchema,
  titledFlashcardsGenerationOutputSchema,
  titledQuizGenerationOutputSchema
} from './materials/entities/material-generation.entity.ts';
export type {
  HistoryPreview,
  HistoryPrune,
  HistoryScope
} from './materials/entities/material-history.entity.ts';
export {
  historyPolicySchema,
  historyPreviewSchema,
  historyPruneSchema,
  historyScopeSchema,
  historyVersionIdsSchema
} from './materials/entities/material-history.entity.ts';
export type {
  MaterialCitationPage,
  MaterialPage,
  MaterialVersionPage
} from './materials/entities/material-page.entity.ts';
export {
  citationPageSchema,
  materialPageSchema as materialListPageSchema,
  versionPageSchema as materialVersionPageSchema
} from './materials/entities/material-page.entity.ts';
export type { MaterialVersionFile } from './materials/entities/material-version-file.entity.ts';
export {
  learningExportFormatSchema,
  materialAidExportSchema,
  materialVersionFileSchema
} from './materials/entities/material-version-file.entity.ts';
export type {
  MaterialDetailDto,
  MaterialKind,
  MaterialSummaryDto,
  MaterialVersionDetailDto,
  MaterialVersionSummary
} from './materials/entities/material.entity.ts';
export {
  materialCreatorSchema,
  materialDetailSchema,
  materialKindSchema,
  materialSummarySchema,
  materialVersionDetailSchema,
  materialVersionSummarySchema
} from './materials/entities/material.entity.ts';
export type { WrittenExamResult } from './materials/entities/written-exam.entity.ts';
export {
  writtenExamAgentInputSchema,
  writtenExamAgentOutputSchema,
  writtenExamAnswerLimit,
  writtenExamResultSchema,
  writtenExamTopicLimit,
  writtenExamTurnLimit
} from './materials/entities/written-exam.entity.ts';
export type { AssistantChats, AssistantChatsInput } from './notes/dto/assistant-chats.dto.ts';
export {
  assistantChatsInputSchema,
  assistantChatsSchema
} from './notes/dto/assistant-chats.dto.ts';
export type {
  AssistantAskInput,
  AssistantChatStart,
  AssistantCompactionInput,
  AssistantContextInput,
  AssistantNoteInput,
  AssistantToolIntent,
  AssistantToolKey,
  AssistantToolResult,
  NoteAssistantInput
} from './notes/dto/assistant-inputs.dto.ts';
export {
  assistantAskInputSchema,
  assistantChatStartSchema,
  assistantCompactionInputSchema,
  assistantContextInputSchema,
  assistantNoteInputSchema,
  assistantToolIntentSchema,
  assistantToolKeySchema,
  assistantToolResultSchema,
  noteAssistantInputSchema
} from './notes/dto/assistant-inputs.dto.ts';
export type {
  ConvertMessageInput,
  EditMessageInput,
  MessageIdInput,
  PostMessageInput,
  QuestionInput,
  QuestionVersionInput,
  ReanswerInput,
  ReplyVersionInput,
  RewriteMessageInput,
  SetActiveVersionInput,
  SetMessageKindInput,
  UpdateMessageDescriptionInput
} from './notes/dto/message-inputs.dto.ts';
export {
  convertMessageInputSchema,
  editMessageInputSchema,
  messageIdInputSchema,
  postMessageInputSchema,
  questionInputSchema,
  questionVersionInputSchema,
  reanswerInputSchema,
  replyVersionInputSchema,
  rewriteMessageInputSchema,
  rewriteOriginSchema,
  setActiveVersionInputSchema,
  setMessageKindInputSchema,
  updateMessageDescriptionInputSchema
} from './notes/dto/message-inputs.dto.ts';
export type { NoteArchiveInput, SetNoteItemArchived } from './notes/dto/note-archive.dto.ts';
export { noteArchiveInputSchema, setNoteItemArchivedSchema } from './notes/dto/note-archive.dto.ts';
export type {
  CaptureStudyEvidenceInput,
  CountNotesInput,
  CreateNoteInput,
  CreateUntitledNoteInput,
  MergeNotesInput,
  NoteBodyInput,
  NoteIdInput,
  RenameNoteInput,
  SaveNoteBodyInput
} from './notes/dto/note-inputs.dto.ts';
export {
  captureStudyEvidenceInputSchema,
  countNotesInputSchema,
  createNoteInputSchema,
  createUntitledNoteInputSchema,
  mergeNotesInputSchema,
  noteBodyInputSchema,
  noteIdInputSchema,
  renameNoteInputSchema,
  saveNoteBodyInputSchema
} from './notes/dto/note-inputs.dto.ts';
export type { NoteCursor, NotePage, NotePageInput } from './notes/dto/note-page.dto.ts';
export {
  noteCursorSchema,
  notePageInputSchema,
  notePageSchema
} from './notes/dto/note-page.dto.ts';
export type {
  CaptureNoteContext,
  NoteSelectionInput,
  UpdateNoteSelection
} from './notes/dto/note-selection.dto.ts';
export {
  captureNoteContextSchema,
  noteSelectionInputSchema,
  updateNoteSelectionSchema
} from './notes/dto/note-selection.dto.ts';
export type { NoteWorkInput, NoteWorkPage } from './notes/dto/note-work.dto.ts';
export { noteWorkInputSchema, noteWorkPageSchema } from './notes/dto/note-work.dto.ts';
export type {
  AskInput,
  PublishReplyInput,
  PublishTitleInput,
  ReplyRequestInput,
  ReplySnapshotInput,
  RewriteAgentInput,
  TitleSnapshotInput
} from './notes/dto/reply-inputs.dto.ts';
export {
  askInputSchema,
  publishReplyInputSchema,
  publishTitleInputSchema,
  replyRequestInputSchema,
  replySnapshotInputSchema,
  rewriteAgentInputSchema,
  titleSnapshotInputSchema
} from './notes/dto/reply-inputs.dto.ts';
export type {
  TransformSuggestionField,
  TransformSuggestionInput,
  TransformSuggestionLanguage
} from './notes/dto/suggest-transform-field.dto.ts';
export {
  transformSuggestionFieldSchema,
  transformSuggestionInputSchema,
  transformSuggestionLanguageSchema
} from './notes/dto/suggest-transform-field.dto.ts';
export type { ThreadInput, ThreadPage } from './notes/dto/thread-page.dto.ts';
export { threadInputSchema, threadPageSchema } from './notes/dto/thread-page.dto.ts';
export type {
  ArchivedNoteItem,
  NoteArchiveTarget
} from './notes/entities/archived-note-item.entity.ts';
export {
  archivedNoteItemSchema,
  noteArchiveTargetSchema
} from './notes/entities/archived-note-item.entity.ts';
export type {
  AssistantChat,
  AssistantCompactionPlan,
  AssistantContext,
  AssistantMemory,
  AssistantMemoryMessage,
  AssistantToolReceipt
} from './notes/entities/assistant.entity.ts';
export {
  assistantChatSchema,
  assistantCompactionPlanSchema,
  assistantContextSchema,
  assistantMemoryMessageSchema,
  assistantMemorySchema,
  assistantToolReceiptSchema
} from './notes/entities/assistant.entity.ts';
export type {
  ChatMessage,
  MessageCitation,
  MessagePart,
  MessageVersion,
  MessageVersionCitations,
  QuestionClassification,
  QuestionKind,
  VersionOrigin,
  VersionStatus
} from './notes/entities/chat-message.entity.ts';
export {
  captureKeySchema,
  chatMessageSchema,
  messageCitationSchema,
  messageDescriptionSchema,
  messagePartSchema,
  messageVersionCitationsSchema,
  messageVersionSchema,
  questionClassificationSchema,
  questionKindSchema,
  sectionTitleSchema,
  sectionTitleTextSchema,
  versionOriginSchema,
  versionStatusSchema
} from './notes/entities/chat-message.entity.ts';
export type { MessageConversion } from './notes/entities/message-conversion.entity.ts';
export { messageConversionSchema } from './notes/entities/message-conversion.entity.ts';
export type { NoteBody } from './notes/entities/note-body.entity.ts';
export { noteBodySchema } from './notes/entities/note-body.entity.ts';
export type {
  MessageRole,
  NoteContextIntent,
  NoteMessageSnapshot,
  NoteSelection,
  NoteSelectionTarget,
  ResolvedSelection,
  RunPreferences,
  RunSelectionContext,
  SelectionRange,
  SelectionReference
} from './notes/entities/note-context.entity.ts';
export {
  messageRoleSchema,
  noteContextIntentSchema,
  noteMessageSnapshotSchema,
  noteSelectionSchema,
  noteSelectionTargetSchema,
  resolvedSelectionSchema,
  runPreferencesSchema,
  runSelectionContextSchema,
  selectionRangeSchema,
  selectionReferenceSchema,
  selectionTargetsSchema
} from './notes/entities/note-context.entity.ts';
export type { CopyNoteContent, RecordingCopy } from './notes/entities/note-copy.entity.ts';
export { copyNoteContentSchema, recordingCopySchema } from './notes/entities/note-copy.entity.ts';
export type { NoteDeletion } from './notes/entities/note-deletion.entity.ts';
export { noteDeletionSchema } from './notes/entities/note-deletion.entity.ts';
export {
  messageFormats,
  messageFormatSchema,
  NoteMode,
  noteModes,
  noteModeSchema
} from './notes/entities/note-mode.entity.ts';
export type { NoteSummaries, NoteSummary } from './notes/entities/note-summary.entity.ts';
export { noteSummariesSchema, noteSummarySchema } from './notes/entities/note-summary.entity.ts';
export type { NoteWorkItem, NoteWorkKind } from './notes/entities/note-work.entity.ts';
export { noteWorkItemSchema, noteWorkKindSchema } from './notes/entities/note-work.entity.ts';
export type { Note, TitleSource } from './notes/entities/note.entity.ts';
export { noteSchema, titleSourceSchema } from './notes/entities/note.entity.ts';
export type {
  AskResult,
  PendingReplyAttachment,
  ReplyGeneration,
  ReplyRequest,
  ReplySnapshot,
  ReplyVersion
} from './notes/entities/reply.entity.ts';
export {
  askResultSchema,
  pendingReplyAttachmentSchema,
  replyGenerationSchema,
  replyRequestSchema,
  replySnapshotSchema,
  replyVersionSchema
} from './notes/entities/reply.entity.ts';
export type { TitleRequest, TitleSnapshot } from './notes/entities/title.entity.ts';
export { titleRequestSchema, titleSnapshotSchema } from './notes/entities/title.entity.ts';
export { assistantContextBudget } from './notes/assistant-context-budget.ts';
export { canConvertMessage } from './notes/can-convert-message.ts';
export { notebookBodyCaptureKey } from './notes/notebook-body.ts';
export { selectionReferenceKey } from './notes/selection-reference-key.ts';
export type {
  ApplyProposalInput,
  KeepProposalInput,
  ProposalKey
} from './pages/dto/apply-proposal.dto.ts';
export {
  applyProposalSchema,
  keepProposalSchema,
  proposalKeySchema
} from './pages/dto/apply-proposal.dto.ts';
export type {
  CreateGeneratedPageInput,
  CreatePageInput,
  SourceCopyInput
} from './pages/dto/create-page.dto.ts';
export {
  authoredPageInputLimit,
  createGeneratedSchema,
  createSchema,
  sourceCopySchema
} from './pages/dto/create-page.dto.ts';
export type {
  CountPagesInput,
  ListMergesInput,
  ListPagesInput,
  ListVersionsInput
} from './pages/dto/list-pages.dto.ts';
export {
  listSchema,
  mergesInputSchema,
  countInputSchema as pageCountInputSchema,
  versionsSchema
} from './pages/dto/list-pages.dto.ts';
export type {
  ArchivePageInput,
  PageKey,
  PageLink,
  PageMetadataInput,
  PageProjectLink,
  VersionKey
} from './pages/dto/page-inputs.dto.ts';
export {
  archiveSchema,
  linkSchema,
  metadataSchema,
  pageKeySchema,
  projectLinkSchema,
  versionKeySchema
} from './pages/dto/page-inputs.dto.ts';
export type { TransformPublication } from './pages/dto/publish-transform.dto.ts';
export { transformPublicationSchema } from './pages/dto/publish-transform.dto.ts';
export type {
  DeletePageInput,
  PageHistoryInput,
  RetirePageHistoryInput
} from './pages/dto/retire-page-history.dto.ts';
export { deleteSchema, historySchema, retireSchema } from './pages/dto/retire-page-history.dto.ts';
export type {
  PublishPageInput,
  RestorePageInput,
  SavePageInput
} from './pages/dto/save-page.dto.ts';
export { publishSchema, restoreSchema, saveSchema } from './pages/dto/save-page.dto.ts';
export type {
  MergeRequest,
  RetryTransformInput,
  StudyNotesRequest,
  TransformKey,
  TransformRequest
} from './pages/dto/transform-page.dto.ts';
export {
  mergeRequestSchema,
  retryTransformSchema,
  studyNotesInstructionLimit,
  studyNotesRequestSchema,
  transformKeySchema,
  transformRequestSchema
} from './pages/dto/transform-page.dto.ts';
export type { CreateGeneratedOutcome, EditOutcome } from './pages/entities/page-edit.entity.ts';
export {
  createGeneratedOutcomeSchema,
  editOutcomeSchema
} from './pages/entities/page-edit.entity.ts';
export type { PageAnnotation, PageAssessment } from './pages/entities/page-evidence.entity.ts';
export { annotationSchema, assessmentSchema } from './pages/entities/page-evidence.entity.ts';
export type { PageProposal, ProposalOutcome } from './pages/entities/page-proposal.entity.ts';
export { proposalOutcomeSchema, proposalSchema } from './pages/entities/page-proposal.entity.ts';
export type { RetirementPreview } from './pages/entities/page-retirement.entity.ts';
export { retirementPreviewSchema } from './pages/entities/page-retirement.entity.ts';
export type {
  PageTransformContext,
  StoredTransformRequest,
  TransformReport,
  TransformSnapshot
} from './pages/entities/page-transform.entity.ts';
export {
  pageTransformContextSchema,
  storedTransformRequestSchema,
  transformReportSchema,
  transformSnapshotSchema
} from './pages/entities/page-transform.entity.ts';
export type {
  ExactPageInput,
  Page,
  PageCitation,
  PageList,
  PageSummary,
  PageVersion,
  PageVersionPage
} from './pages/entities/page.entity.ts';
export {
  authoredContentSchema,
  detailSchema,
  exactInputSchema,
  keySchema,
  citationSchema as pageCitationSchema,
  pageListSchema,
  pageTitleSchema,
  versionPageSchema as pageVersionPageSchema,
  summarySchema,
  versionSchema
} from './pages/entities/page.entity.ts';
export type {
  CreateProjectInput,
  ProjectIdInput,
  ProjectNoteInput,
  RenameProjectInput,
  SetExamInput,
  SetProjectIconInput
} from './projects/dto/project-inputs.dto.ts';
export {
  createProjectInputSchema,
  projectIdInputSchema,
  projectNoteInputSchema,
  renameProjectInputSchema,
  setExamInputSchema,
  setProjectIconInputSchema
} from './projects/dto/project-inputs.dto.ts';
export type { ProjectPage, ProjectPageInput } from './projects/dto/project-page.dto.ts';
export { projectPageInputSchema, projectPageSchema } from './projects/dto/project-page.dto.ts';
export type { Project, ProjectIcon } from './projects/entities/project.entity.ts';
export {
  automaticProjectIcon,
  projectEmojis,
  projectIconColors,
  projectIconSchema,
  projectInitials,
  projectSchema,
  projectSymbols
} from './projects/entities/project.entity.ts';
export type {
  DependencyScope,
  Kinded,
  LiveClientMessage,
  LiveFrame,
  LiveResult,
  LiveServerMessage,
  MutationPolicy,
  Policy,
  QueryPolicy
} from './protocol.ts';
export {
  allDependencies,
  livePath,
  mutation,
  policyOf,
  procedureAt,
  query,
  rpcPath
} from './protocol.ts';
export type {
  AppendRecordingInput,
  CreateRecordingInput,
  PostRecordingInput,
  RecordingIdInput,
  RecordingPostInput
} from './recordings/dto/recording-inputs.dto.ts';
export {
  appendRecordingInputSchema,
  createRecordingInputSchema,
  postRecordingInputSchema,
  recordingIdInputSchema,
  recordingPostInputSchema
} from './recordings/dto/recording-inputs.dto.ts';
export type { RecordingPage, RecordingPageInput } from './recordings/dto/recording-page.dto.ts';
export {
  recordingPageInputSchema,
  recordingPageSchema
} from './recordings/dto/recording-page.dto.ts';
export type {
  Recording,
  RecordingPost,
  RecordingView
} from './recordings/entities/recording.entity.ts';
export {
  recordingPostSchema,
  recordingSchema,
  recordingViewSchema
} from './recordings/entities/recording.entity.ts';
export { citedMarkers, renumberCitations, validateCitations } from './sources/citations.ts';
export {
  correctBlockText,
  createBlock,
  decodeBlockContent,
  encodeBlockContent,
  plainBlock,
  validBlockTextRange
} from './sources/document.ts';
export type { ImportCapabilityInput } from './sources/dto/check-import-capability.dto.ts';
export { importCapabilityInputSchema } from './sources/dto/check-import-capability.dto.ts';
export type { TextConversionInput } from './sources/dto/convert-text.dto.ts';
export { textConversionInputSchema } from './sources/dto/convert-text.dto.ts';
export type {
  CurrentExtractionInput,
  ExactExtractionInput,
  ExtractionHistoryInput,
  RevisionExportInput
} from './sources/dto/extraction-inputs.dto.ts';
export {
  currentExtractionInputSchema,
  exactExtractionInputSchema,
  extractionHistoryInputSchema,
  revisionExportInputSchema
} from './sources/dto/extraction-inputs.dto.ts';
export type { NoteSourcesInput } from './sources/dto/list-note-sources.dto.ts';
export { noteSourcesInputSchema } from './sources/dto/list-note-sources.dto.ts';
export type { CountSourcesInput, SourcePageInput } from './sources/dto/list-sources.dto.ts';
export { countSourcesInputSchema, sourcePageInputSchema } from './sources/dto/list-sources.dto.ts';
export type { SourcePreviewInput } from './sources/dto/preview-source.dto.ts';
export { sourcePreviewInputSchema } from './sources/dto/preview-source.dto.ts';
export type {
  SourceHistoryInput,
  SourceHistoryRetire
} from './sources/dto/retire-source-history.dto.ts';
export {
  sourceHistoryInputSchema,
  sourceHistoryRetireSchema
} from './sources/dto/retire-source-history.dto.ts';
export type {
  AddLinkInput,
  CorrectBlockInput,
  CreateSourceInput,
  ReplaceSourceInput,
  RequestProcessingInput,
  SetSourceProjectInput,
  SourceIdInput
} from './sources/dto/source-inputs.dto.ts';
export {
  addLinkInputSchema,
  correctBlockInputSchema,
  createSourceInputSchema,
  replaceSourceInputSchema,
  requestProcessingInputSchema,
  setSourceProjectInputSchema,
  sourceIdInputSchema
} from './sources/dto/source-inputs.dto.ts';
export type { Citation } from './sources/entities/citation.entity.ts';
export { sourceCitationSchema } from './sources/entities/citation.entity.ts';
export type { ConversionStrategy } from './sources/entities/conversion-strategy.entity.ts';
export {
  conversionStrategyIdSchema,
  conversionStrategySchema,
  textConversionOutputSchema
} from './sources/entities/conversion-strategy.entity.ts';
export type {
  Anchor,
  Block,
  BlockContent,
  BlockId,
  BlockKind,
  Document,
  Inline
} from './sources/entities/document.entity.ts';
export {
  anchorSchema,
  blockContentSchema,
  blockIdSchema,
  blockKinds,
  blockSchema,
  canonicalText,
  documentSchema,
  hasTextualContent,
  validDocumentHref
} from './sources/entities/document.entity.ts';
export type {
  ExactExtraction,
  ExtractionCursor,
  ExtractionIdentity,
  ExtractionKey,
  ExtractionPage,
  RevisionExport
} from './sources/entities/extraction.entity.ts';
export {
  exactExtractionSchema,
  extractionCursorSchema,
  extractionIdentitySchema,
  extractionKeySchema,
  extractionPageSchema,
  extractionRevisionSchema,
  revisionExportSchema
} from './sources/entities/extraction.entity.ts';
export type { ImportCapability } from './sources/entities/import-capability.entity.ts';
export { importCapabilitySchema } from './sources/entities/import-capability.entity.ts';
export type { NoteSource, SourceLink } from './sources/entities/note-source.entity.ts';
export { noteSourceSchema, sourceLinkSchema } from './sources/entities/note-source.entity.ts';
export type { SourceHistoryPreview } from './sources/entities/source-history.entity.ts';
export {
  sourceHistoryPreviewSchema,
  sourceHistoryTokenSchema
} from './sources/entities/source-history.entity.ts';
export type { SourcePreview } from './sources/entities/source-preview.entity.ts';
export { sourcePreviewSchema } from './sources/entities/source-preview.entity.ts';
export type {
  SourceProcessing,
  SourceProcessingJob
} from './sources/entities/source-processing.entity.ts';
export {
  sourceProcessingJobSchema,
  sourceProcessingSchema,
  sourceRevisionSchema
} from './sources/entities/source-processing.entity.ts';
export type {
  Source,
  SourceDeletionPreview,
  SourceExport,
  SourcePage
} from './sources/entities/source.entity.ts';
export {
  sourceDeletionPreviewSchema,
  sourceExportSchema,
  sourcePageSchema,
  sourceSchema
} from './sources/entities/source.entity.ts';
export { isDelimitedSource } from './sources/preview.ts';
export type { Detected, SourceKind, SourceOrigin } from './sources/sniff.ts';
export {
  detectedMime,
  MAX_SOURCE_BYTES,
  sniff,
  sourceKindSchema,
  sourceKinds,
  sourceOriginSchema,
  uploadedSourceOrigins,
  viewerExtension
} from './sources/sniff.ts';
export type {
  AcceptRestoreInput,
  BackupInput,
  ImportBackupInput
} from './system/dto/backup-inputs.dto.ts';
export {
  acceptRestoreSchema,
  backupInputSchema,
  importBackupInputSchema
} from './system/dto/backup-inputs.dto.ts';
export type { SearchInput } from './system/dto/search.dto.ts';
export { searchInputSchema } from './system/dto/search.dto.ts';
export type {
  BackupId,
  BackupManifest,
  BackupScope,
  RestorePreview,
  RestoreStatus,
  RestoreToken
} from './system/entities/backup.entity.ts';
export {
  backupBytesSchema,
  backupDigestSchema,
  backupIdSchema,
  backupManifestSchema,
  backupScopeSchema,
  MAX_BACKUP_BYTES,
  MAX_MANAGED_BACKUPS,
  restorePreviewSchema,
  restoreStates,
  restoreStatusSchema,
  restoreTokenSchema
} from './system/entities/backup.entity.ts';
export type { Health } from './system/entities/health.entity.ts';
export { healthSchema } from './system/entities/health.entity.ts';
export type {
  SearchHit,
  SearchKind,
  SearchResult,
  SearchTarget
} from './system/entities/search.entity.ts';
export {
  searchHitSchema,
  searchKindSchema,
  searchResultSchema,
  searchTargetSchema
} from './system/entities/search.entity.ts';
export type { CancelInstallInput } from './voice/dto/cancel-install.dto.ts';
export { cancelInstallInputSchema } from './voice/dto/cancel-install.dto.ts';
export type { DictationInput } from './voice/dto/transcribe.dto.ts';
export { dictationInputSchema, MAX_DICTATION_SAMPLES } from './voice/dto/transcribe.dto.ts';
export type { Transcription } from './voice/entities/transcription.entity.ts';
export { transcriptionSchema } from './voice/entities/transcription.entity.ts';
export type {
  VoiceInstallationId,
  VoiceModel,
  VoiceStatus
} from './voice/entities/voice-status.entity.ts';
export {
  voiceInstallationIdSchema,
  voiceModelSchema,
  voiceStatusSchema
} from './voice/entities/voice-status.entity.ts';
export type {
  CancelExecutionInput,
  CancellationMode,
  ExecutionIdInput
} from './workflows/dto/execution-inputs.dto.ts';
export {
  cancelExecutionInputSchema,
  cancellationModeSchema,
  executionIdInputSchema
} from './workflows/dto/execution-inputs.dto.ts';
export type { ExecutionsInput, ExecutionsPage } from './workflows/dto/execution-page.dto.ts';
export { executionsInputSchema, executionsPageSchema } from './workflows/dto/execution-page.dto.ts';
export type { AgentPhase } from './workflows/entities/agent-phase.entity.ts';
export { agentPhaseSchema } from './workflows/entities/agent-phase.entity.ts';
export type { ConfigurationWaitReason } from './workflows/entities/configuration-wait.entity.ts';
export {
  configurationWaitReasons,
  configurationWaitReasonSchema
} from './workflows/entities/configuration-wait.entity.ts';
export type {
  Execution,
  ExecutionCursor,
  ExecutionId,
  ExecutionStatus
} from './workflows/entities/execution.entity.ts';
export {
  executionCursorSchema,
  executionIdSchema,
  executionSchema,
  executionStatuses,
  executionStatusSchema
} from './workflows/entities/execution.entity.ts';
export { wire, wireJsonSerializers } from './wire.ts';
export type { AiProvider } from './auth/entities/ai-provider.entity.ts';
export { aiProviderSchema } from './auth/entities/ai-provider.entity.ts';
export type { SignInAttempt, SignInStatus } from './auth/entities/sign-in.entity.ts';
export { signInAttemptSchema, signInStatusSchema } from './auth/entities/sign-in.entity.ts';
export type { ApiKeyInput } from './auth/dto/save-api-key.dto.ts';
export { apiKeyInputSchema } from './auth/dto/save-api-key.dto.ts';
export type {
  CancelSignInInput,
  FinishSignInInput,
  StartSignInInput
} from './auth/dto/sign-in.dto.ts';
export {
  cancelSignInInputSchema,
  finishSignInInputSchema,
  signInCallbackUrlSchema,
  startSignInInputSchema
} from './auth/dto/sign-in.dto.ts';
export type { UsageQuery } from './settings/dto/query-usage.dto.ts';
export { usageQuerySchema } from './settings/dto/query-usage.dto.ts';
export type { AppearancePreferencesPatch } from './settings/dto/save-appearance-preferences.dto.ts';
export { appearancePreferencesPatchSchema } from './settings/dto/save-appearance-preferences.dto.ts';
export type { SaveModelTierInput } from './settings/dto/save-model-tier.dto.ts';
export { saveModelTierSchema } from './settings/dto/save-model-tier.dto.ts';
export type { VoiceSettingsPatch } from './settings/dto/save-voice-settings.dto.ts';
export { voiceSettingsPatchSchema } from './settings/dto/save-voice-settings.dto.ts';
export type { AgentRuleKey, AgentRules } from './settings/entities/agent-rules.entity.ts';
export {
  AgentRule,
  agentRulesSchema,
  defaultAgentRules,
  maxAgentRuleLength
} from './settings/entities/agent-rules.entity.ts';
export type { AppSettings } from './settings/entities/app-settings.entity.ts';
export {
  Appearance,
  appSettingsSchema,
  Language
} from './settings/entities/app-settings.entity.ts';
export type { AppearancePreferences } from './settings/entities/appearance-preferences.entity.ts';
export {
  appearancePreferencesSchema,
  defaultAppearancePreferences
} from './settings/entities/appearance-preferences.entity.ts';
export type { ConcurrencySettings } from './settings/entities/concurrency-settings.entity.ts';
export {
  concurrencySettingsSchema,
  defaultConcurrencySettings
} from './settings/entities/concurrency-settings.entity.ts';
export type {
  LlmSettings,
  ModelSelection,
  ModelTier,
  TierSetup
} from './settings/entities/llm-settings.entity.ts';
export {
  apiKeyProviderIdSchema,
  chatGptModelIds,
  LlmModel,
  LlmProvider,
  llmSettingsSchema,
  modelIdSchema,
  modelSelectionSchema,
  modelTiers,
  tierSetupSchema
} from './settings/entities/llm-settings.entity.ts';
export type { MaterialSettings } from './settings/entities/material-settings.entity.ts';
export { materialSettingsSchema } from './settings/entities/material-settings.entity.ts';
export type {
  ModelCatalog,
  ModelCatalogRefresh,
  ModelCatalogView,
  ModelSuggestions,
  ModelUpdate
} from './settings/entities/model-update.entity.ts';
export {
  modelCatalogRefreshSchema,
  modelCatalogSchema,
  modelCatalogViewSchema,
  modelSuggestionsSchema,
  modelUpdateSchema
} from './settings/entities/model-update.entity.ts';
export type {
  QuizSettings,
  SpecializedPracticeKind
} from './settings/entities/quiz-settings.entity.ts';
export {
  defaultQuizSettings,
  practiceGenerationSettings,
  quizSettingsSchema
} from './settings/entities/quiz-settings.entity.ts';
export type { ReviewSettings } from './settings/entities/review-settings.entity.ts';
export { reviewSettingsSchema } from './settings/entities/review-settings.entity.ts';
export type { UsageRecord, UsageReport } from './settings/entities/usage-report.entity.ts';
export { usageRecordSchema, usageReportSchema } from './settings/entities/usage-report.entity.ts';
export type { VoiceSettings } from './settings/entities/voice-settings.entity.ts';
export {
  defaultVoiceSettings,
  voiceSettingsSchema
} from './settings/entities/voice-settings.entity.ts';
export type { WorkspacePreferences } from './settings/entities/workspace-preferences.entity.ts';
export {
  defaultWorkspacePreferences,
  workspacePreferencesSchema
} from './settings/entities/workspace-preferences.entity.ts';
export type {
  SelectThemeInput,
  ThemeIdInput,
  ThemeJsonInput
} from './themes/dto/theme-inputs.dto.ts';
export {
  selectThemeInputSchema,
  themeIdInputSchema,
  themeJsonInputSchema
} from './themes/dto/theme-inputs.dto.ts';
export type { ThemePage, ThemePageInput } from './themes/dto/theme-page.dto.ts';
export { themePageInputSchema, themePageSchema } from './themes/dto/theme-page.dto.ts';
export type { ThemeCatalogEntry, ThemeFile } from './themes/entities/theme-file.entity.ts';
export { themeCatalogEntrySchema, themeFileSchema } from './themes/entities/theme-file.entity.ts';
export type { ThemeColorKey } from './themes/keys.ts';
export { themeColorKeys } from './themes/keys.ts';
export type { StudyClient, StudyClientOptions } from './client.ts';
export { createStudyClient, studyErrorOf } from './client.ts';
export type { AssistantToolName } from './ai/assistant-tools.ts';
export { assistantToolNameSchema } from './ai/assistant-tools.ts';
export { compactionInputSchema, compactionOutputSchema } from './ai/compaction.ts';
export { gradeInputSchema, gradeOutputSchema } from './ai/grade.ts';
export type {
  MaterialGenerationHistory,
  MaterialGenerationHistoryReferences,
  MaterialGenerationPlan,
  MaterialNoveltyReview
} from './ai/material-generation.ts';
export {
  materialGenerationCandidateInputSchema,
  materialGenerationHistoryInputSchema,
  materialGenerationHistoryReferencesSchema,
  materialGenerationHistorySchema,
  materialGenerationPlanInputSchema,
  materialGenerationPlanProcedureInputSchema,
  materialGenerationPlanSchema,
  materialGenerationProcedureInputSchema,
  materialNoveltyItemSchema,
  materialNoveltyProcedureInputSchema,
  materialNoveltyReviewInputSchema,
  materialNoveltyReviewSchema
} from './ai/material-generation.ts';
export { materialStudyNotesSchema } from './ai/material-study-notes.ts';
export type { PageTransformOutput } from './ai/page-transform.ts';
export { pageTransformOutputSchema } from './ai/page-transform.ts';
export type {
  AgentObservation,
  AgentProgress,
  AgentProgressInput,
  AgentRunId,
  AgentToolProgress,
  AgentUpdate,
  ProcedurePurpose,
  ProcedureTrace
} from './ai/progress.ts';
export {
  agentObservationSchema,
  agentProgressInputSchema,
  agentProgressLimit,
  agentProgressPageSchema,
  agentProgressSchema,
  agentRunIdSchema,
  agentToolProgressSchema,
  agentUpdateSchema,
  procedurePurposeSchema,
  procedureTraceSchema
} from './ai/progress.ts';
export { replyInputSchema, replyOutputSchema } from './ai/reply.ts';
export { promptInputSchema, textOutputSchema } from './ai/shared.ts';
export { sourceEvidenceSchema, sourcesInputSchema, sourcesOutputSchema } from './ai/sources.ts';
export { titleInputSchema, titleOutputSchema } from './ai/title.ts';
export {
  visionTranscriptionInputSchema,
  visionTranscriptionOutputSchema
} from './ai/vision-transcription.ts';
export type {
  NoteGenerationRequested,
  QuizAnswerSubmitted,
  SourcePublicationRequested,
  TransformSuggestionRequested,
  WorkflowEvent,
  WorkflowEventType
} from './events.ts';
export {
  integrationImportRequestedSchema,
  materialDeletionRequestedSchema,
  materialGenerationFailedSchema,
  materialGenerationRequestedSchema,
  materialHistoryPruneRequestedSchema,
  materialPublishedSchema,
  noteDeletionRequestedSchema,
  noteGenerationRequestedSchema,
  noteQuestionRequestedSchema,
  noteSectionTitleRequestedSchema,
  noteTitleRequestedSchema,
  pageGenerationRequestedSchema,
  practiceSlotRequestedSchema,
  quizAnswerSubmittedSchema,
  recordingPostRequestedSchema,
  sourceCorrectionRequestedSchema,
  sourceDeletedSchema,
  sourceIndexedSchema,
  sourceProcessingFailedSchema,
  sourceProcessingRequestedSchema,
  sourceProjectChangedSchema,
  transformSuggestionRequestedSchema,
  workflowEventSchema
} from './events.ts';
export { exportFormatSchema, exportOmissionSchema, MAX_EXPORT_BYTES } from './exports.ts';
export { noteSearchTargetSchema, projectSearchTargetSchema } from './search/targets.ts';
