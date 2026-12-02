/** @file Shared server capabilities for feature declarations and runtime composition; platform modules import each other directly to keep this entry point acyclic. */

export {
  AiAdmission,
  admissionLayer,
  makeAdmission,
  withAdmissionSettings
} from './ai/admission.ts';
export { AgentOutputError, Agents, generateAgent, layer as agentsLayer } from './ai/agents.ts';
export type { AgentsConfig } from './ai/agents.ts';
export { decodeAccount, encodeAccount } from './ai/auth/persistence.ts';
export { ChatGptSession } from './ai/auth/service.ts';
export { sourcesTool } from './ai/captured-sources-tool.ts';
export { defineContextPreparation } from './ai/context-preparation/index.ts';
export type { ContextPreparation } from './ai/context-preparation/index.ts';
export { planSourcePassages } from './ai/context-preparation/planner.ts';
export { createEvidenceCatalog } from './ai/evidence.ts';
export type { CatalogIdentities } from './ai/providers/catalog.ts';
export {
  catalogIdentitiesSchema,
  fetchApiKeyCatalog,
  ModelUpdateNotices
} from './ai/providers/catalog.ts';
export { allowsAiModel } from './ai/providers/model-policy.ts';
export { createApiKeyModel } from './ai/providers/api-key-model.ts';
export { makeChatGptCatalog } from './ai/providers/chatgpt/catalog.ts';
export { createChatGptModel } from './ai/providers/chatgpt/model.ts';
export { AuthManager } from './ai/providers/chatgpt/session.ts';
export type { AccessSeed, Account } from './ai/providers/chatgpt/session.ts';
export { SignIn, acquireSignIn, signInCallbackPage } from './ai/providers/chatgpt/signin.ts';
export { getApiKeyProvider, providerCatalog } from './ai/providers/registry.ts';
export { makeAgentToolkit } from './ai/tool-adapter.ts';
export { webSearchTool } from './ai/web-search-tool.ts';
export { exportBudget } from './content-export/budget.ts';
export { BackupStorage, ManagedBackups } from './database/backups.ts';
export type { SnapshotPolicy } from './database/backups.ts';
export { decodeStoredBlock } from './database/content-block.ts';
export { contentInputColumns } from './database/content-input.ts';
export { ServerContext } from './database/context.ts';
export { Database, databaseChanges } from './database/database.ts';
export { liveQueriesLayer } from './database/live-queries.ts';
export { acquireDatabaseOwnership } from './database/ownership.ts';
export { requireRow } from './database/rows.ts';
export { defineActivity, resumableActivity } from './definitions/define-activity.ts';
export { defineAgent, defineTool } from './definitions/define-agent.ts';
export { agentGeneration, agentRunner } from './definitions/agent-generation.ts';
export {
  bindable,
  fromAsync,
  isFailure,
  perCall,
  promisified
} from './definitions/async-bridge.ts';
export type { AsyncContext, Promisified } from './definitions/async-bridge.ts';
export type { AgentDefinition, AiRuntimeAdapters, ToolWiki } from './definitions/define-agent.ts';
export { defineProcedure, runProcedure, procedureTool } from './definitions/define-procedure.ts';
export { withProcedures } from './definitions/define-procedure.ts';
export type { ProcedureContext } from './definitions/define-procedure.ts';
export { defineRpc } from './definitions/define-rpc.ts';
export { asyncOperation, defineService, waitingFor } from './definitions/define-service.ts';
export type { Waiting } from './definitions/define-service.ts';
export {
  defineStore,
  atomic,
  publicationAtomic,
  storeMutation,
  storeQuery,
  transaction,
  transactionDatabase,
  useStore
} from './definitions/define-store.ts';
export type { StoreResources, Transaction } from './definitions/define-store.ts';
export { defineWorkflow } from './definitions/define-workflow.ts';
export { defineWorkflowHandler } from './definitions/define-workflow-handler.ts';
export type {
  StepContext,
  ToolCall,
  WorkflowContext
} from './definitions/define-workflow-handler.ts';
export { impactToken } from './definitions/impact-token.ts';
export { pageById } from './definitions/page-by-id.ts';
export { validatedMutation } from './definitions/validated-mutation.ts';
export {
  asStudyError,
  classifyError,
  normalizeError,
  orStudyError
} from './errors/classify-error.ts';
export { invalid } from './errors/domain-error.ts';
export { posixPaths } from './filesystem/index.ts';
export { fetchPage, validateLink } from './http/index.ts';
export {
  observeOperation,
  recordAiTokens,
  recordAuthCallbackRejection,
  recordUsageFailure,
  recordModelUpdateFailure,
  safeMetadata
} from './observability/index.ts';
export { UsageStore } from './observability/usage-store.ts';
export { cursorPage } from './pagination.ts';
export { serveRpc } from './rpc/bun.ts';
export { newMemory, reviewMemory } from './scheduling/fsrs.ts';
export type { Memory } from './scheduling/fsrs.ts';
export { unixSeconds } from './time/index.ts';
export {
  agentProgressSnapshot,
  discardInterruptedAgentProgress,
  observeAgentProgress
} from './workflows/agent-progress.ts';
export { reconcileCancellation } from './workflows/cancellation.ts';
export { cleanupActivity } from './workflows/cleanup.ts';
export { WorkflowConfiguration, notifyConfigurationChanged } from './workflows/configuration.ts';
export { WorkflowControl, cancelExecution } from './workflows/control.ts';
export { workflowExecution } from './workflows/execution.ts';
export { initializeWorkflowInfrastructure, workflowEngineLayer } from './workflows/engine.ts';
export { decodeEvent, emitEvent, encodeEvent } from './workflows/events.ts';
export { WorkerLifecycle } from './workflows/lifecycle.ts';
export { withPublicationGuard } from './workflows/publication.ts';
export type { PublicationGuard } from './workflows/publication.ts';
export { WorkflowRetirementStore } from './workflows/retirement.ts';
export { retryResumableActivity } from './workflows/retry.ts';
export { workflowStore } from './workflows/store.ts';
export {
  admitPending,
  dispatchPending,
  refreshExecutionSnapshots,
  triggeredExecutionId
} from './workflows/triggers.ts';

export { VoiceModels } from './speech/models.ts';
export type { SpeechAsset } from './speech/models.ts';
export { VoiceRuntime, transcribeInProcess } from './speech/runtime.ts';
export type { VoiceRuntimeAdapters, VoiceRecognitionInput } from './speech/runtime.ts';
export { optional } from './definitions/define-rpc.ts';
export { snapshotFeed } from './definitions/snapshot-feed.ts';
