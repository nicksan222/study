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
export type { ContentInput } from './inputs.ts';
export {
  contentInputKey,
  contentInputSchema,
  contentRangeSchema,
  documentInputSchema,
  noteStudyInputSchema,
  resolvedContentInputSchema
} from './inputs.ts';
export type { IntegrationImportKey, IntegrationImportsInput, PreviewIntegrationInput, StartIntegrationImportInput } from './integrations/dto/integration-inputs.dto.ts';
export { integrationImportKeySchema, integrationImportsInputSchema, previewIntegrationInputSchema, providersInputSchema, startIntegrationImportSchema } from './integrations/dto/integration-inputs.dto.ts';
export type { IntegrationImport, IntegrationImportId, IntegrationImportItem } from './integrations/entities/integration-import.entity.ts';
export { integrationImportIdSchema, integrationImportItemSchema, integrationImportSchema } from './integrations/entities/integration-import.entity.ts';
export type { IntegrationFile, IntegrationInput, IntegrationNote, IntegrationPlan, IntegrationWarning } from './integrations/entities/integration-plan.entity.ts';
export { integrationFileSchema, integrationInputSchema, integrationNoteSchema, integrationPlanSchema, integrationWarningSchema, MAX_INTEGRATION_BYTES } from './integrations/entities/integration-plan.entity.ts';
export type { IntegrationProvider } from './integrations/entities/integration-provider.entity.ts';
export { integrationProviderIdSchema, integrationProviderSchema } from './integrations/entities/integration-provider.entity.ts';
export type { AttemptsInput, AttemptsPage } from './learning/dto/attempts-page.dto.ts';
export { attemptsInputSchema, attemptsPageSchema } from './learning/dto/attempts-page.dto.ts';
export type { CardInput, ReviewCardInput } from './learning/dto/card-inputs.dto.ts';
export { cardInputSchema, reviewCardInputSchema } from './learning/dto/card-inputs.dto.ts';
export type { DueCardsInput, DueCardsPage } from './learning/dto/due-cards-page.dto.ts';
export { dueCardsInputSchema, dueCardsPageSchema } from './learning/dto/due-cards-page.dto.ts';
export type { AnswerPracticeQuestionInput, PracticeInput, PublishPracticeSlotInput, RetryPracticeQuestionInput, StartPracticeInput } from './learning/dto/practice-inputs.dto.ts';
export { answerPracticeQuestionInputSchema, practiceInputSchema, publishPracticeSlotInputSchema, retryPracticeQuestionInputSchema, startPracticeInputSchema } from './learning/dto/practice-inputs.dto.ts';
export type { AnswerQuestionInput, AttemptInput, PublishGradeInput, StartQuizInput } from './learning/dto/quiz-inputs.dto.ts';
export { answerQuestionInputSchema, attemptInputSchema, publishGradeInputSchema, startQuizInputSchema } from './learning/dto/quiz-inputs.dto.ts';
export type { ReviewHistoryInput, ReviewHistoryPage } from './learning/dto/review-history-page.dto.ts';
export { reviewHistoryInputSchema, reviewHistoryPageSchema } from './learning/dto/review-history-page.dto.ts';
export type { MaterialProgressInput, StudySummaryInput } from './learning/dto/study-progress-inputs.dto.ts';
export { materialProgressInputSchema, studySummaryInputSchema } from './learning/dto/study-progress-inputs.dto.ts';
export type { CardReview, CardSchedule, DueCard, FlashcardSnapshot, ReviewedCard, ReviewHistoryItem } from './learning/entities/flashcard.entity.ts';
export { cardReviewSchema, cardScheduleSchema, dueCardSchema, flashcardSnapshotSchema, reviewedCardSchema, reviewHistoryItemSchema } from './learning/entities/flashcard.entity.ts';
export type { LearningRating, LearningVerdict } from './learning/entities/learning.entity.ts';
export { learningIdSchema, learningRatingSchema, learningTimeSchema, learningVerdictSchema } from './learning/entities/learning.entity.ts';
export type { Practice, PracticeSlot } from './learning/entities/practice.entity.ts';
export { practiceSchema, practiceSlotSchema } from './learning/entities/practice.entity.ts';
export type { MatchingAssociations, OrderingAnswer, QuizAnswer } from './learning/entities/quiz-answer.entity.ts';
export { matchingAnswerSchema, matchingAssociationsSchema, orderingAnswerJsonSchema, orderingAnswerSchema, quizAnswerSchema } from './learning/entities/quiz-answer.entity.ts';
export type { AttemptSummary, GradingSnapshot, QuizAttempt, QuizAttemptCompleted, QuizAttemptCompletedQuestion, QuizAttemptInProgress, QuizAttemptRow } from './learning/entities/quiz-attempt.entity.ts';
export { attemptSummarySchema, gradingSnapshotSchema, quizAttemptCompletedSchema, quizAttemptInProgressSchema, quizAttemptRowSchema, quizAttemptSchema } from './learning/entities/quiz-attempt.entity.ts';
export type { MaterialProgress, StudySummary } from './learning/entities/study-progress.entity.ts';
export { materialProgressSchema, studySummarySchema } from './learning/entities/study-progress.entity.ts';
export type { JsonValue } from './json.ts';
export type { MatchingPairs } from './materials/entities/matching-pair.entity.ts';
export { matchingPairsSchema } from './materials/entities/matching-pair.entity.ts';
export {
  messageFormats,
  messageFormatSchema,
  NoteMode,
  noteModes,
  noteModeSchema
} from './notes/entities/note-mode.entity.ts';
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
export type { AppendRecordingInput, CreateRecordingInput, PostRecordingInput, RecordingIdInput, RecordingPostInput } from './recordings/dto/recording-inputs.dto.ts';
export { appendRecordingInputSchema, createRecordingInputSchema, postRecordingInputSchema, recordingIdInputSchema, recordingPostInputSchema } from './recordings/dto/recording-inputs.dto.ts';
export type { RecordingPage, RecordingPageInput } from './recordings/dto/recording-page.dto.ts';
export { recordingPageInputSchema, recordingPageSchema } from './recordings/dto/recording-page.dto.ts';
export type { Recording, RecordingPost, RecordingView } from './recordings/entities/recording.entity.ts';
export { recordingPostSchema, recordingSchema, recordingViewSchema } from './recordings/entities/recording.entity.ts';
export type {
  BlockContent,
  BlockId,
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
export { wire } from './wire.ts';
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
  QuizAnswerSubmitted,
  SourcePublicationRequested,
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
