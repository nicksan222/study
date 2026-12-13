export type { Contract } from './contract.ts';
export { contract } from './contract.ts';
export type { ErrorKind } from './errors.ts';
export { asStudyError, errorKindSchema, isFailure, isRetryable, StudyError } from './errors.ts';
export type {
  ContentSnapshotId,
  MaterialId,
  MaterialVersionId,
  MessageId,
  NoteId,
  PageId,
  PageVersionId,
  ProjectId,
  QuizAttemptId,
  QuizQuestionId,
  SourceId,
  VersionId
} from './ids.ts';
export {
  contentSnapshotIdSchema,
  identifyMatchingPair,
  materialIdSchema,
  materialVersionIdSchema,
  messageIdSchema,
  noteIdSchema,
  pageIdSchema,
  pageVersionIdSchema,
  projectIdSchema,
  quizAttemptIdSchema,
  quizOrderingItemIdSchema,
  sourceIdSchema,
  versionIdSchema
} from './ids.ts';
export type { ContentInput } from './inputs.ts';
export { contentInputKey, contentInputSchema } from './inputs.ts';
export type {
  IntegrationImport,
  IntegrationImportId
} from '../integrations/entities/integration-import.entity.ts';
export { integrationImportIdSchema } from '../integrations/entities/integration-import.entity.ts';
export type { IntegrationWarning } from '../integrations/entities/integration-plan.entity.ts';
export { MAX_INTEGRATION_BYTES } from '../integrations/entities/integration-plan.entity.ts';
export type { AnswerQuestionInput } from '../learning/dto/quiz-inputs.dto.ts';
export { dueCardSchema, reviewedCardSchema } from '../learning/entities/flashcard.entity.ts';
export type { QuizAnswer } from '../learning/entities/quiz-answer.entity.ts';
export { quizAnswerSchema } from '../learning/entities/quiz-answer.entity.ts';
export type {
  QuizAttempt,
  QuizAttemptCompleted,
  QuizAttemptInProgress
} from '../learning/entities/quiz-attempt.entity.ts';
export {
  quizAttemptCompletedSchema,
  quizAttemptInProgressSchema
} from '../learning/entities/quiz-attempt.entity.ts';
export type { MaterialProgress } from '../learning/entities/study-progress.entity.ts';
export type { JsonValue } from './json.ts';
export type {
  AttachMaterialInput,
  CreateMaterialInput
} from '../materials/dto/create-material.dto.ts';
export type { RequestMaterialDeletion } from '../materials/dto/delete-material.dto.ts';
export type { RequestHistoryPrune } from '../materials/dto/prune-history.dto.ts';
export { requestHistoryPruneSchema } from '../materials/dto/prune-history.dto.ts';
export type { MaterialGenerationInput } from '../materials/dto/request-material-generation.dto.ts';
export { materialGenerationInputSchema } from '../materials/dto/request-material-generation.dto.ts';
export type { WrittenExamInput } from '../materials/dto/take-written-exam.dto.ts';
export type {
  MaterialContentInput,
  MaterialQuestionInput
} from '../materials/entities/material-content.entity.ts';
export {
  isTextQuestionKind,
  materialContentInputSchema,
  materialFlashcardsContentInputSchema
} from '../materials/entities/material-content.entity.ts';
export type {
  MaterialDeletion,
  MaterialDeletionPreview
} from '../materials/entities/material-deletion.entity.ts';
export {
  materialDeletionPreviewSchema,
  materialDeletionSchema
} from '../materials/entities/material-deletion.entity.ts';
export type {
  MaterialGeneration,
  MaterialGenerationSnapshot
} from '../materials/entities/material-generation.entity.ts';
export {
  materialGenerationPayloadSchema,
  materialGenerationSchema,
  materialGenerationSnapshotSchema,
  titledQuizGenerationOutputSchema
} from '../materials/entities/material-generation.entity.ts';
export type {
  HistoryPreview,
  HistoryPrune
} from '../materials/entities/material-history.entity.ts';
export {
  historyPreviewSchema,
  historyPruneSchema,
  historyScopeSchema,
  historyVersionIdsSchema
} from '../materials/entities/material-history.entity.ts';
export type { MaterialCitationPage } from '../materials/entities/material-page.entity.ts';
export type {
  MaterialDetailDto,
  MaterialKind,
  MaterialSummaryDto,
  MaterialVersionDetailDto
} from '../materials/entities/material.entity.ts';
export {
  materialDetailSchema,
  materialKindSchema,
  materialSummarySchema,
  materialVersionDetailSchema,
  materialVersionSummarySchema
} from '../materials/entities/material.entity.ts';
export type { WrittenExamResult } from '../materials/entities/written-exam.entity.ts';
export {
  writtenExamAgentInputSchema,
  writtenExamAgentOutputSchema,
  writtenExamAnswerLimit,
  writtenExamTopicLimit
} from '../materials/entities/written-exam.entity.ts';
export type { AssistantAskInput } from '../notes/dto/assistant-inputs.dto.ts';
export { assistantAskInputSchema } from '../notes/dto/assistant-inputs.dto.ts';
export type {
  EditMessageInput,
  PostMessageInput,
  RewriteMessageInput,
  SetActiveVersionInput
} from '../notes/dto/message-inputs.dto.ts';
export { questionInputSchema, replyVersionInputSchema } from '../notes/dto/message-inputs.dto.ts';
export type { NoteCursor, NotePageInput } from '../notes/dto/note-page.dto.ts';
export { notePageInputSchema } from '../notes/dto/note-page.dto.ts';
export type { NoteWorkPage } from '../notes/dto/note-work.dto.ts';
export type { AskInput } from '../notes/dto/reply-inputs.dto.ts';
export type {
  ArchivedNoteItem,
  NoteArchiveTarget
} from '../notes/entities/archived-note-item.entity.ts';
export { archivedNoteItemSchema } from '../notes/entities/archived-note-item.entity.ts';
export type { ChatMessage, MessageVersion } from '../notes/entities/chat-message.entity.ts';
export {
  chatMessageSchema,
  messageVersionCitationsSchema,
  questionClassificationSchema
} from '../notes/entities/chat-message.entity.ts';
export type {
  RunSelectionContext,
  SelectionReference
} from '../notes/entities/note-context.entity.ts';
export { noteSelectionSchema } from '../notes/entities/note-context.entity.ts';
export type { NoteDeletion } from '../notes/entities/note-deletion.entity.ts';
export { noteDeletionSchema } from '../notes/entities/note-deletion.entity.ts';
export { NoteMode } from '../notes/entities/note-mode.entity.ts';
export type { NoteSummaries } from '../notes/entities/note-summary.entity.ts';
export type { NoteWorkItem } from '../notes/entities/note-work.entity.ts';
export type { Note } from '../notes/entities/note.entity.ts';
export { noteSchema } from '../notes/entities/note.entity.ts';
export type { AskResult } from '../notes/entities/reply.entity.ts';
export { askResultSchema } from '../notes/entities/reply.entity.ts';
export { canConvertMessage } from '../notes/support/can-convert-message.shared.ts';
export { notebookBodyCaptureKey } from '../notes/support/notebook-body.shared.ts';
export { selectionReferenceKey } from '../notes/support/selection-reference-key.shared.ts';
export type { ApplyProposalInput, KeepProposalInput } from '../pages/dto/apply-proposal.dto.ts';
export {
  applyProposalSchema,
  keepProposalSchema,
  proposalKeySchema
} from '../pages/dto/apply-proposal.dto.ts';
export type { CreatePageInput, SourceCopyInput } from '../pages/dto/create-page.dto.ts';
export {
  authoredPageInputLimit,
  createGeneratedSchema,
  createSchema,
  sourceCopySchema
} from '../pages/dto/create-page.dto.ts';
export { listSchema } from '../pages/dto/list-pages.dto.ts';
export {
  archiveSchema,
  linkSchema,
  metadataSchema,
  pageKeySchema,
  projectLinkSchema
} from '../pages/dto/page-inputs.dto.ts';
export type { TransformPublication } from '../pages/dto/publish-transform.dto.ts';
export { transformPublicationSchema } from '../pages/dto/publish-transform.dto.ts';
export type { RestorePageInput, SavePageInput } from '../pages/dto/save-page.dto.ts';
export { publishSchema, restoreSchema, saveSchema } from '../pages/dto/save-page.dto.ts';
export type {
  StudyNotesRequest,
  TransformKey,
  TransformRequest
} from '../pages/dto/transform-page.dto.ts';
export { studyNotesInstructionLimit } from '../pages/dto/transform-page.dto.ts';
export type { EditOutcome } from '../pages/entities/page-edit.entity.ts';
export { editOutcomeSchema } from '../pages/entities/page-edit.entity.ts';
export { annotationSchema, assessmentSchema } from '../pages/entities/page-evidence.entity.ts';
export type { ProposalOutcome } from '../pages/entities/page-proposal.entity.ts';
export type {
  PageTransformContext,
  TransformSnapshot
} from '../pages/entities/page-transform.entity.ts';
export { transformSnapshotSchema } from '../pages/entities/page-transform.entity.ts';
export type { Page, PageList, PageSummary, PageVersion } from '../pages/entities/page.entity.ts';
export {
  authoredContentSchema,
  detailSchema,
  citationSchema as pageCitationSchema,
  summarySchema
} from '../pages/entities/page.entity.ts';
export { projectNoteInputSchema } from '../projects/dto/project-inputs.dto.ts';
export type { ProjectPage } from '../projects/dto/project-page.dto.ts';
export type { Project, ProjectIcon } from '../projects/entities/project.entity.ts';
export {
  automaticProjectIcon,
  projectEmojis,
  projectIconColors,
  projectIconSchema,
  projectInitials,
  projectSchema,
  projectSymbols
} from '../projects/entities/project.entity.ts';
export type { Change, DependencyScope, Policy } from './protocol.ts';
export { allDependencies, policyOf, procedureAt, rpcPath } from './protocol.ts';
export {
  citedMarkers,
  renumberCitations,
  validateCitations
} from '../sources/support/citations.shared.ts';
export {
  createBlock,
  decodeBlockContent,
  encodeBlockContent,
  plainBlock,
  validBlockTextRange
} from '../sources/support/document.shared.ts';
export { noteSourcesInputSchema } from '../sources/dto/list-note-sources.dto.ts';
export type { SourceHistoryRetire } from '../sources/dto/retire-source-history.dto.ts';
export type {
  Anchor,
  Block,
  BlockContent,
  BlockId,
  Document,
  Inline
} from '../sources/entities/document.entity.ts';
export {
  anchorSchema,
  blockContentSchema,
  blockIdSchema,
  blockSchema,
  canonicalText,
  documentSchema,
  hasTextualContent
} from '../sources/entities/document.entity.ts';
export type { ExactExtraction } from '../sources/entities/extraction.entity.ts';
export {
  exactExtractionSchema,
  revisionExportSchema
} from '../sources/entities/extraction.entity.ts';
export type { ImportCapability } from '../sources/entities/import-capability.entity.ts';
export type { NoteSource } from '../sources/entities/note-source.entity.ts';
export type { SourceHistoryPreview } from '../sources/entities/source-history.entity.ts';
export type { SourcePreview } from '../sources/entities/source-preview.entity.ts';
export type { SourceProcessingJob } from '../sources/entities/source-processing.entity.ts';
export type { Source } from '../sources/entities/source.entity.ts';
export { sourceSchema } from '../sources/entities/source.entity.ts';
export { isDelimitedSource } from '../sources/support/preview.shared.ts';
export type { SourceKind, SourceOrigin } from '../sources/support/sniff.shared.ts';
export { sniff, uploadedSourceOrigins } from '../sources/support/sniff.shared.ts';
export type { AcceptRestoreInput } from '../system/dto/backup-inputs.dto.ts';
export type {
  BackupId,
  BackupManifest,
  ListedBackup,
  RestorePreview,
  RestoreStatus
} from '../system/entities/backup.entity.ts';
export {
  backupIdSchema,
  MAX_BACKUP_BYTES,
  MAX_MANAGED_BACKUPS,
  restoreStatusSchema,
  restoreTokenSchema
} from '../system/entities/backup.entity.ts';
export type { SearchResult } from '../system/entities/search.entity.ts';
export type { CancelInstallInput } from '../voice/dto/cancel-install.dto.ts';
export { MAX_DICTATION_SAMPLES } from '../voice/dto/transcribe.dto.ts';
export type { VoiceStatus } from '../voice/entities/voice-status.entity.ts';
export { voiceInstallationIdSchema } from '../voice/entities/voice-status.entity.ts';
export type { ExecutionsPage } from '../workflows/dto/execution-page.dto.ts';
export type { ConfigurationWaitReason } from '../workflows/entities/configuration-wait.entity.ts';
export type {
  Execution,
  ExecutionCursor,
  ExecutionId
} from '../workflows/entities/execution.entity.ts';
export {
  executionIdSchema,
  sourceCorrectionWorkflow,
  sourceIngestionWorkflow
} from '../workflows/entities/execution.entity.ts';
export { wire, wireJsonSerializers } from './wire.ts';
export type { AiProvider } from '../auth/entities/ai-provider.entity.ts';
export type { SignInAttempt } from '../auth/entities/sign-in.entity.ts';
export { apiKeyInputSchema } from '../auth/dto/save-api-key.dto.ts';
export type { UsageQuery } from '../settings/dto/query-usage.dto.ts';
export type { AppearancePreferencesPatch } from '../settings/dto/save-appearance-preferences.dto.ts';
export { saveModelTierSchema } from '../settings/dto/save-model-tier.dto.ts';
export type { AgentRuleKey, AgentRules } from '../settings/entities/agent-rules.entity.ts';
export {
  AgentRule,
  agentRulesSchema,
  defaultAgentRules,
  maxAgentRuleLength
} from '../settings/entities/agent-rules.entity.ts';
export type { AppSettings } from '../settings/entities/app-settings.entity.ts';
export {
  Appearance,
  appSettingsSchema,
  Language
} from '../settings/entities/app-settings.entity.ts';
export { defaultAppearancePreferences } from '../settings/entities/appearance-preferences.entity.ts';
export type { ConcurrencySettings } from '../settings/entities/concurrency-settings.entity.ts';
export type { ModelTier, TierSetup } from '../settings/entities/llm-settings.entity.ts';
export type { TursoUpload } from '../settings/entities/storage-settings.entity.ts';
export {
  isInferenceKeyProvider,
  chatGptModelIds,
  LlmModel,
  LlmProvider
} from '../settings/entities/llm-settings.entity.ts';
export type { ModelUpdate } from '../settings/entities/model-update.entity.ts';
export type {
  QuizSettings,
  SpecializedPracticeKind
} from '../settings/entities/quiz-settings.entity.ts';
export {
  defaultQuizSettings,
  practiceGenerationSettings,
  quizSettingsSchema
} from '../settings/entities/quiz-settings.entity.ts';
export type { UsageRecord, UsageReport } from '../settings/entities/usage-report.entity.ts';
export { usageRecordSchema } from '../settings/entities/usage-report.entity.ts';
export type { VoiceSettings } from '../settings/entities/voice-settings.entity.ts';
export { defaultVoiceSettings } from '../settings/entities/voice-settings.entity.ts';
export type { WorkspacePreferences } from '../settings/entities/workspace-preferences.entity.ts';
export {
  defaultWorkspacePreferences,
  workspacePreferencesSchema
} from '../settings/entities/workspace-preferences.entity.ts';
export { themeColorKeys } from '../settings/themes/entities/theme-file.entity.ts';
export type { StudyClient } from './client.ts';
export { createStudyClient, createStudyLink } from './client.ts';
export type { AssistantToolName } from '../notes/assistant/dto/assistant-tool-name.dto.ts';
export { assistantToolNameSchema } from '../notes/assistant/dto/assistant-tool-name.dto.ts';
export { gradeInputSchema, gradeOutputSchema } from '../learning/quizzes/dto/grade.dto.ts';
export type {
  MaterialGenerationHistory,
  MaterialGenerationPlan,
  MaterialNoveltyReview
} from '../materials/generation/dto/material-generation-model.dto.ts';
export {
  materialGenerationPlanInputSchema,
  materialGenerationPlanSchema,
  materialNoveltyReviewInputSchema,
  materialNoveltyReviewSchema
} from '../materials/generation/dto/material-generation-model.dto.ts';
export { materialStudyNotesSchema } from '../materials/generation/dto/material-study-notes.dto.ts';
export { pageTransformOutputSchema } from '../pages/transforms/dto/page-transform-model.dto.ts';
export type {
  AgentProgress,
  AgentProgressInput,
  AgentToolProgress
} from '../workflows/dto/agent-progress.dto.ts';
export {
  agentProgressLimit,
  agentProgressPageSchema,
  agentRunIdSchema
} from '../workflows/dto/agent-progress.dto.ts';
export {
  assistantAgentNames,
  replyInputSchema,
  replyOutputSchema
} from '../notes/replies/dto/reply-model.dto.ts';
export { promptInputSchema } from './ai/shared.ts';
export { titleInputSchema } from '../notes/metadata/dto/title-input.dto.ts';
export type { WorkflowEventType } from './events.ts';
export { themeFailureSchema } from '../settings/themes/support/theme-failure.shared.ts';
