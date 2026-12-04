import type { SourceId, ContentSnapshotId, SourceCopyInput, Page, Source } from '@study/contracts';
import { skipToken, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

import { localFamily, useLocalCell } from '../note-workspace/local-state';
import { describeExtractionJob, isPublished } from './extraction-job';

/** Current and pinned extraction reads never borrow another revision's body. */
export function useSourceExtraction(
  id: SourceId,
  exact?: { revision: bigint; snapshotId: ContentSnapshotId },
  enabled = true
) {
  const current = useQuery(
    orpc.sources.currentExtraction.queryOptions({
      input: enabled && !exact ? { id } : skipToken
    })
  );
  const pinned = useQuery(
    orpc.sources.extraction.queryOptions({
      input:
        enabled && exact
          ? { sourceId: id, revision: exact.revision, snapshotId: exact.snapshotId }
          : skipToken
    })
  );

  return exact ? pinned : current;
}

const extractionWorkflows = ['source-ingestion/v1', 'source-correction/v1'];

/** The bounded live workflow view follows the source's current request identity. */
export function useSourceProcessingExecution(id: SourceId, enabled = true) {
  const processing = useQuery(
    orpc.sources.sourceProcessing.queryOptions({ input: enabled ? { id } : skipToken })
  );
  const correlationId = processing.data?.requestId ?? undefined;
  const executions = useQuery(
    orpc.workflows.executions.queryOptions({
      input:
        enabled && correlationId !== undefined
          ? { correlationId, workflows: extractionWorkflows, limit: 1 }
          : skipToken
    })
  );

  return {
    processing: processing.data,
    isPending: processing.isPending || (correlationId !== undefined && executions.isPending),
    isError: processing.isError || (correlationId !== undefined && executions.isError),
    data: executions.data?.items.find(
      (item) => item.correlationId === correlationId && extractionWorkflows.includes(item.workflow)
    )
  };
}

type ProcessingExecution = ReturnType<typeof useSourceProcessingExecution>;

function capabilityReason(state: ProcessingExecution) {
  if (isPublished(state.processing)) return;

  if (state.data?.failureKind === 'unsupported') return 'retry';

  if (!state.data && !state.isPending && !state.isError && state.processing?.requestedAtMs == null)
    return 'classify';
}

function useExtractionCapability(
  source: Source | undefined,
  state: ProcessingExecution,
  enabled: boolean
) {
  const reason = enabled && source && source.kind !== 'link' ? capabilityReason(state) : undefined;
  const capability = useQuery(
    orpc.sources.importCapability.queryOptions({
      input: source && reason !== undefined ? { kind: source.kind, mime: source.mime } : skipToken
    })
  );

  return {
    capability: reason ? capability.data : undefined,
    pending: reason === 'classify' && capability.isPending,
    unavailable: reason === 'classify' && capability.isError
  };
}

export function useExtractionJob(id: SourceId, source?: Source, enabled = true) {
  const state = useSourceProcessingExecution(id, enabled);
  const capability = useExtractionCapability(source, state, enabled);
  process.stderr.write('JOB ' + JSON.stringify({p: state.processing?.requestId, pend: state.isPending, c: capability.capability?.status, cp: capability.pending}) + '\n');

  return describeExtractionJob({
    processing: state.processing,
    execution: state.data,
    capability: capability.capability,
    pending: state.isPending || capability.pending,
    unavailable: state.isError || capability.unavailable
  });
}

type Input = SourceCopyInput;

type CopyState = { pending: boolean; input?: Input; page?: Page; error?: unknown };

const copies = localFamily((_id: SourceId): CopyState => ({ pending: false }));

/** An immutable draft request survives reconnects until its receipt is acknowledged. */
export function useSourceCopy(sourceId: SourceId) {
  const cell = copies(sourceId);
  const state = useLocalCell(cell);
  const setState = cell.set;

  async function copy(extraction: {
    revision: bigint;
    snapshotId: Input['snapshotId'];
    name: string;
  }) {
    const current = cell.get();

    if (current.pending) return;

    if (current.page) return current.page;

    const input = current.input ?? {
      sourceId,
      createKey: crypto.randomUUID(),
      title: extraction.name,
      revision: extraction.revision,
      snapshotId: extraction.snapshotId
    };

    setState({ pending: true, input });

    try {
      const page = await orpc.pages.copySource.call(input);

      setState({ pending: false, input, page });

      return page;
    } catch (error) {
      setState({ pending: false, input, error });

      return;
    }
  }

  function acknowledge() {
    const current = cell.get();

    if (current.page && !current.pending) setState({ pending: false });
  }

  async function open(
    extraction: Parameters<typeof copy>[0] | null | undefined,
    onOpen: (page: Page) => void
  ) {
    if (!extraction) return;

    const page = await copy(extraction);

    if (page) onOpen(page);
  }

  return { ...state, copy, open, acknowledge };
}
