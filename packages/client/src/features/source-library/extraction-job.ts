import type { StaticMessageKey } from '@study/localization';
import { isRetryable, sourceCorrectionWorkflow, sourceIngestionWorkflow } from '@study/server/api';
import type {
  ConfigurationWaitReason,
  ErrorKind,
  Execution,
  ImportCapability,
  SourceProcessingJob
} from '@study/server/api';

import { aiFailures, needsAiSettings } from '#client/lib/ai-failure.tsx';

type Processing = SourceProcessingJob;

type Capability = ImportCapability;

const statusLabels = {
  loading: 'MaterialExtractionLoading',
  unavailable: 'UploadedMaterialsStatusUnavailable',
  idle: 'MaterialExtractionIdle',
  queued: 'MaterialExtractionQueued',
  running: 'MaterialExtractionRunning',
  suspended: 'MaterialExtractionSuspended',
  waiting: 'SidebarAiSettings',
  cancelling: 'MaterialExtractionCancelling',
  cancelled: 'MaterialExtractionCancelled',
  failed: 'SourceExtractionFailed',
  unsupported: 'SourceExtractionUnsupported',
  complete: 'MaterialExtractionComplete'
} as const;

/** The original stays readable meanwhile, so the copy names the extraction as what is paused. */
export const extractionWaits = {
  auth: 'MaterialExtractionWaitAuth',
  config: 'MaterialExtractionWaitConfig',
  model_unavailable: 'MaterialExtractionWaitModel'
} as const satisfies Record<ConfigurationWaitReason, StaticMessageKey>;

type Status = keyof typeof statusLabels;

/** Why the AI provider did not extract the text, and whether Settings comes before a retry. */
type ProviderFailure = {
  message: StaticMessageKey;
  settings: 'first' | 'after_retry' | 'unneeded';
};

export type ExtractionJob = {
  status: Status;
  summary: StaticMessageKey;
  waitReason?: ConfigurationWaitReason;
  providerFailure?: ProviderFailure;
  sidebar: StaticMessageKey;
  retained: boolean;
  retryRevision?: number;
  updatedAtMs?: number;
  runningExecutionId?: Execution['id'];
};

const sidebarLabels: Partial<Record<Status, ExtractionJob['sidebar']>> = {
  complete: 'UploadedMaterialsReady',
  failed: 'UploadedMaterialsFailed',
  unsupported: 'MaterialOriginalOnly'
} as const;

export function isPublished(processing: Processing | undefined) {
  return !!processing?.documentId && processing.requestId === processing.publishedRequestId;
}

/** A model may refuse a file that Study itself supports, which says nothing about the file type. */
function readsWithModel(capability: Capability | undefined) {
  return capability?.path === 'vision';
}

function executionStatus(execution: Execution, { capability, pending }: JobInput): Status {
  if (execution.status === 'cancelled' || execution.failureKind === 'cancelled') return 'cancelled';

  if (execution.outcome === 'failure') {
    // The cause is unknown until the capability says whether a model was reading the file.
    if (pending) return 'loading';

    if (execution.failureKind !== 'unsupported') return 'failed';

    return readsWithModel(capability) ? 'failed' : 'unsupported';
  }

  if (execution.configurationWaitReason) return 'waiting';

  // A successful execution alone does not establish that the current source was published.
  if (execution.status === 'completed') return 'unavailable';

  return execution.status;
}

type JobInput = {
  processing?: Processing;
  execution?: Execution;
  capability?: Capability;
  pending: boolean;
  unavailable: boolean;
};

function requestStatus(input: JobInput): Status {
  const { processing, execution, capability, pending, unavailable } = input;

  if (isPublished(processing)) return 'complete';

  if (unavailable) return 'unavailable';

  if (execution) return executionStatus(execution, input);

  if (pending) return 'loading';

  if (processing?.requestedAtMs != null) return 'queued';

  if (capability?.reason === 'no_decoder') return 'unsupported';

  return 'idle';
}

function isExtractionRetryable(
  kind: Execution['failureKind'],
  providerFailure: ProviderFailure | undefined
) {
  return !!providerFailure || (kind !== null && (kind === 'internal' || isRetryable(kind)));
}

function describeProviderFailure(
  status: Status,
  { execution, capability }: JobInput
): ProviderFailure | undefined {
  const kind = execution?.failureKind;

  // A correction edits text that is already extracted, so it never reaches the provider.
  if (
    status !== 'failed' ||
    !kind ||
    execution.workflow !== sourceIngestionWorkflow ||
    !readsWithModel(capability)
  )
    return;

  if (kind === 'unsupported')
    return { message: 'SourceExtractionModelRejected', settings: 'first' };

  if (!hasAiFailure(kind)) return;

  if (needsAiSettings(kind)) return { message: aiFailures[kind], settings: 'first' };

  return {
    message: aiFailures[kind],
    settings: kind === 'rate_limited' ? 'after_retry' : 'unneeded'
  };
}

function hasAiFailure(kind: ErrorKind): kind is keyof typeof aiFailures {
  return kind in aiFailures;
}

function retryRevision(
  status: Status,
  { processing, execution, capability }: JobInput,
  providerFailure: ProviderFailure | undefined
) {
  // Retrying ingestion would discard the original operation for a failed correction.
  if (!processing || execution?.workflow !== sourceIngestionWorkflow) return;

  if (status === 'cancelled') return processing.revision;

  if (status === 'unsupported' && capability?.status === 'supported') return processing.revision;

  if (status === 'failed' && isExtractionRetryable(execution.failureKind, providerFailure))
    return processing.revision;
}

function waitReason(status: Status, execution?: Execution) {
  return status === 'waiting' ? (execution?.configurationWaitReason ?? undefined) : undefined;
}

function summaryLabel(status: Status, execution?: Execution): StaticMessageKey {
  const wait = waitReason(status, execution);

  if (wait) return extractionWaits[wait];

  if (status === 'unsupported' && !execution) return 'MaterialExtractionNoDecoder';

  if (status === 'running' && execution?.workflow === sourceCorrectionWorkflow)
    return 'MaterialCorrectionRunning';

  return statusLabels[status];
}

function lastUpdate(status: Status, { execution, processing }: JobInput) {
  if (execution) return Number(execution.updatedAtMs);

  if (status === 'queued') return processing?.requestedAtMs ?? undefined;
}

export function describeExtractionJob(input: JobInput): ExtractionJob {
  const { processing, execution } = input;
  const status = requestStatus(input);
  const providerFailure = describeProviderFailure(status, input);

  return {
    status,
    summary: providerFailure?.message ?? summaryLabel(status, execution),
    waitReason: waitReason(status, execution),
    providerFailure,
    sidebar: sidebarLabels[status] ?? statusLabels[status],
    retained: !!processing?.documentId && status !== 'complete',
    retryRevision: retryRevision(status, input, providerFailure),
    runningExecutionId: status === 'running' ? execution?.id : undefined,
    updatedAtMs: lastUpdate(status, input)
  };
}
