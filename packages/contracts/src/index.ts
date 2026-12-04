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
export type { IntegrationImportId } from './integrations/entities/integration-import.entity.ts';
export { integrationImportIdSchema } from './integrations/entities/integration-import.entity.ts';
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
export type { ThemeColorKey } from './themes/keys.ts';
export { themeColorKeys } from './themes/keys.ts';
export { themeFileSchema } from './themes/schemas.ts';
export type { StudyClient, StudyClientOptions } from './client.ts';
export { createStudyClient, studyErrorOf } from './client.ts';
