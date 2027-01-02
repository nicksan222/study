import { CancelledIcon, CompletedIcon, ErrorIcon, PauseIcon, QueuedIcon } from '@study/icons';
import { duration, elapsed, joined } from '@study/localization';
import type { Execution, ExecutionCursor, ExecutionsPage } from '@study/server/api';
import {
  Badge,
  Button,
  Loading,
  Notice,
  NoticeAction,
  RetryButton,
  Settings,
  Spinner,
  useNowMinute
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';

import type { AgentActivityStatus } from '#client/features/agent-progress/index.tsx';
import { AgentActivityDetails } from '#client/features/agent-progress/index.tsx';
import { workflowLabel } from '#client/features/agent-progress/index.tsx';
import { orpc } from '#client/lib/api/index.ts';
import { configurationWaits } from '#client/lib/configuration-wait.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

type Cursor = ExecutionCursor;

/** Historical execution identity keeps the inspector available after work leaves the sidebar. */
export function AiActivitySettings({ onOpenModels }: { onOpenModels?: () => void }) {
  const { t } = useI18n();
  const [cursors, setCursors] = useState<readonly (Cursor | undefined)[]>([undefined]);
  const query = useQuery(
    orpc.workflows.executions.queryOptions({ input: { limit: 30, before: cursors.at(-1) } })
  );
  const [selection, setSelection] = useState<Execution>();
  const items = query.data?.items ?? [];
  // Keep the selected snapshot across pagination and refreshes; use live state when still present.
  const selected = items.find((item) => item.id === selection?.id) ?? selection;
  const waitReason = selected && pausedFor(selected);

  return (
    <Settings.Section title={t('AiActivityTitle')}>
      <Settings.Intro>{t('AiActivityDescription')}</Settings.Intro>
      <ActivityList query={query} select={setSelection} />
      <ActivityNavigation
        query={query}
        hasPrevious={cursors.length > 1}
        previous={() => setCursors((previous) => previous.slice(0, -1))}
        next={(cursor) => setCursors((previous) => [...previous, cursor])}
      />
      {selected && (
        <AgentActivityDetails
          executionId={selected.id}
          title={t(workflowLabel(selected.workflow))}
          status={executionStatus(selected)}
          open
          onOpenChange={(open) => {
            if (!open) setSelection(undefined);
          }}
        >
          {waitReason && (
            <Notice
              tone="warning"
              icon={<PauseIcon />}
              action={
                onOpenModels && (
                  <NoticeAction
                    onClick={() => {
                      setSelection(undefined);
                      onOpenModels();
                    }}
                  >
                    {t('AiSettingsTitle')}
                  </NoticeAction>
                )
              }
            >
              {t(configurationWaits[waitReason])}
            </Notice>
          )}
        </AgentActivityDetails>
      )}
    </Settings.Section>
  );
}

type HistoryQuery = UseQueryResult<ExecutionsPage>;

function ActivityList({
  query,
  select
}: {
  query: HistoryQuery;
  select: (item: Execution) => void;
}) {
  const { t } = useI18n();
  const description = useRunDescription();
  const items = query.data?.items ?? [];

  if (query.isPending) return <Loading label={t('AiActivityLoading')} layout="panel" />;

  if (query.isError)
    return (
      <Settings.Status
        action={
          <RetryButton
            variant="outline"
            size="sm"
            label={t('Retry')}
            onClick={() => void query.refetch()}
          />
        }
      >
        {t('AiActivityError')}
      </Settings.Status>
    );

  if (!items.length) return <Settings.Empty>{t('AiActivityEmpty')}</Settings.Empty>;

  return (
    <Settings.Group>
      {items.map((item) => {
        const Icon = executionIcon(item);

        return (
          <Settings.Item
            key={item.id}
            label={t(workflowLabel(item.workflow))}
            description={description(item)}
            icon={<Icon size={14} />}
            status={
              <Badge variant={item.status === 'running' ? 'info' : 'outline'}>
                {t(executionLabel(item))}
              </Badge>
            }
            onClick={() => select(item)}
          />
        );
      })}
    </Settings.Group>
  );
}

/** When the run happened and, once it ended, how long it took. */
function useRunDescription() {
  const { t, locale } = useI18n();
  const now = useNowMinute();

  return (item: Execution) => {
    const started = Number(item.createdAtMs);
    const ended = Number(item.updatedAtMs);
    const when = (at: number) =>
      at <= 8_640_000_000_000_000
        ? elapsed(locale, now - at / 1000)
        : t('workspace.dateUnavailable');
    const took = duration(locale, (ended - started) / 1000);

    if (item.status === 'cancelled')
      return joined([t('AiActivityStopped', { duration: took }), when(ended)]);

    if (item.status === 'completed') return joined([took, when(ended)]);

    const waitReason = pausedFor(item);

    return joined([
      waitReason ? t(configurationWaits[waitReason]) : '',
      t('AiActivityStarted', { time: when(started) })
    ]);
  };
}

function ActivityNavigation({
  query,
  hasPrevious,
  previous,
  next
}: {
  query: HistoryQuery;
  hasPrevious: boolean;
  previous: () => void;
  next: (cursor: Cursor) => void;
}) {
  const { t } = useI18n();

  return (
    <Settings.Actions>
      {hasPrevious && (
        <Button variant="ghost" disabled={query.isFetching} onClick={previous}>
          {t('AiActivityRecent')}
        </Button>
      )}
      {query.data?.next && (
        <Button
          variant="ghost"
          disabled={query.isFetching}
          onClick={() => {
            const cursor = query.data?.next;

            if (cursor) next(cursor);
          }}
        >
          {t('AiActivityOlder')}
        </Button>
      )}
    </Settings.Actions>
  );
}

/** Cancelled executions also report a `cancelled` failure, which is not a failed run. */
function failed(item: Execution) {
  return item.outcome === 'failure' && item.status !== 'cancelled';
}

/** Parked work continues by itself once the AI models settings allow it. */
function pausedFor(item: Execution) {
  return item.status === 'suspended' ? item.configurationWaitReason : null;
}

function executionLabel(item: Execution) {
  return failed(item)
    ? ('workspace.state.failure' as const)
    : (`workspace.state.${item.status}` as const);
}

function executionStatus(item: Execution): AgentActivityStatus {
  if (failed(item)) return 'failed';

  switch (item.status) {
    case 'running':
      return 'running';
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'cancelling':
      return 'stopping';
    default:
      return 'waiting';
  }
}

function executionIcon(item: Execution) {
  if (failed(item)) return ErrorIcon;

  switch (item.status) {
    case 'completed':
      return CompletedIcon;
    case 'cancelled':
      return CancelledIcon;
    case 'running':
      return RunningIcon;
    default:
      return QueuedIcon;
  }
}

function RunningIcon() {
  const { t } = useI18n();

  return <Spinner size="sm" label={t('workspace.state.running')} />;
}
