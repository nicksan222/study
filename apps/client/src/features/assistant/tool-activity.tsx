import { assistantToolNameSchema } from '@study/contracts';
import type { ChatMessage, ErrorKind, agentToolProgressSchema } from '@study/contracts';
import {
  DocumentSourceIcon,
  PageIcon,
  SearchIcon,
  SettingsIcon,
  WorkActivityIcon
} from '@study/icons';
import { Assistant, RetryButton, ToolActivity } from '@study/ui';
import { Schema } from 'effect';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { toolLabels } from '../agent-progress';
import { toolSummary } from './tool-summary';
import { useToolActivity } from './use-tool-activity';

type Tool = typeof agentToolProgressSchema.Type;

const statuses = {
  running: { status: 'running', label: 'AssistantToolWorking' },
  completed: { status: 'done', label: 'AssistantToolDone' },
  failed: { status: 'failed', label: 'AssistantToolError' },
  cancelled: { status: 'stopped', label: 'AssistantToolCancelled' }
} as const;

const failures = {
  auth: 'AssistantToolFailedAuth',
  cancelled: 'AssistantToolFailedCancelled',
  config: 'AssistantToolFailedConfig',
  internal: 'AssistantToolFailedInternal',
  invalid_input: 'AssistantToolFailedInvalidInput',
  model_unavailable: 'AssistantToolFailedModelUnavailable',
  not_enough: 'AssistantToolFailedNotEnough',
  not_found: 'AssistantToolFailedNotFound',
  rate_limited: 'AssistantToolFailedRateLimited',
  transient: 'AssistantToolFailedTransient',
  unsupported: 'AssistantToolFailedUnsupported'
} as const satisfies Record<ErrorKind, string>;

export function AssistantToolActivity({ message }: { message: ChatMessage }) {
  const model = useToolActivity(message);
  const { t } = useI18n();

  if (!model.tools.length) return <ActivityRetry failed={model.error} retry={model.retry} />;

  const running = model.tools.some((tool) => tool.status === 'running');

  return (
    <>
      <Assistant.Activity
        status={running ? 'running' : 'done'}
        label={t(activityLabel(model.tools), { count: model.tools.length })}
      >
        {model.tools.map((tool) => (
          <AssistantTool key={tool.activityId} tool={tool} />
        ))}
      </Assistant.Activity>
      <ActivityRetry failed={model.error} retry={model.retry} />
    </>
  );
}

/** In-progress calls take precedence over terminal failures and cancellations. */
function activityLabel(tools: readonly Tool[]) {
  if (tools.some((tool) => tool.status === 'running')) return 'AssistantActivityRunning';

  if (tools.some((tool) => tool.status === 'cancelled')) return 'AssistantActivityStopped';

  return 'AssistantActivityCompleted';
}

/** Failed calls open on their bounded input and error so the learner sees what went wrong. */
function AssistantTool({ tool }: { tool: Tool }) {
  const { t, number } = useI18n();
  const [open, setOpen] = useState<boolean>();
  const state = statuses[tool.status];
  const known = Schema.is(assistantToolNameSchema)(tool.toolName);
  const name = known ? toolLabels[tool.toolName] : 'AssistantToolOther';
  const input = tool.input && toolSummary(tool.input.text);
  const output = tool.output && toolSummary(tool.output.text);
  const elapsed =
    tool.startedAtMs !== undefined && tool.finishedAtMs !== undefined
      ? t('AssistantToolElapsed', {
          seconds: number(Math.max(0, Number(tool.finishedAtMs - tool.startedAtMs) / 1000), {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
          })
        })
      : undefined;
  const failed = tool.status === 'failed';

  return (
    <Assistant.Tool
      icon={<ToolIcon name={tool.toolName} />}
      label={t(name)}
      detail={input?.inline ?? (known ? undefined : tool.toolName)}
      status={state.status}
      statusLabel={t(state.label)}
      time={elapsed}
      open={open ?? failed}
      onOpenChange={setOpen}
      inputLabel={t('AssistantToolInput')}
      input={input?.lines}
      resultLabel={t(failed ? 'AssistantToolErrorLabel' : 'AssistantToolOutput')}
      result={failed ? t(failures[tool.errorKind ?? 'internal']) : output?.lines}
      notes={toolNotes(tool).map((note) => t(note))}
    />
  );
}

/** Bounded or missing payloads say so instead of presenting a partial value as complete. */
function toolNotes(tool: Tool) {
  return [
    ...(tool.input?.truncated || tool.output?.truncated
      ? (['AssistantToolTruncated'] as const)
      : []),
    ...(!tool.input && !tool.output ? (['AssistantToolNoDetails'] as const) : []),
    ...(!tool.output && tool.status === 'cancelled' ? (['AssistantToolNoOutput'] as const) : [])
  ];
}

function ToolIcon({ name }: { name: string }) {
  if (name.includes('settings')) return <SettingsIcon aria-hidden="true" />;

  if (name.startsWith('list_')) return <SearchIcon aria-hidden="true" />;

  if (name.includes('source')) return <DocumentSourceIcon aria-hidden="true" />;

  if (name.includes('page')) return <PageIcon aria-hidden="true" />;

  return <WorkActivityIcon aria-hidden="true" />;
}

function ActivityRetry({ failed, retry }: { failed: boolean; retry: () => void }) {
  const { t } = useI18n();

  if (!failed) return null;

  return (
    <ToolActivity.Note>
      {t('AssistantActivityUnavailable')}{' '}
      <RetryButton size="sm" variant="ghost-muted" label={t('Retry')} onClick={retry} />
    </ToolActivity.Note>
  );
}
