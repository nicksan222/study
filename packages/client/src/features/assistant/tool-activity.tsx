import {
  BookIcon,
  DocumentSourceIcon,
  PageIcon,
  SearchIcon,
  SettingsIcon,
  WorkActivityIcon
} from '@study/icons';
import { assistantToolNameSchema, projectIdSchema } from '@study/server/api';
import type { AgentToolProgress, ChatMessage, ErrorKind } from '@study/server/api';
import { Assistant, Button, RetryButton, ToolActivity } from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { toolLabels } from '../agent-progress';
import { createdPage, toolDetail, toolResult, toolSummary } from './tool-details';
import { useToolActivity } from './use-tool-activity';

type Tool = AgentToolProgress;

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
        {model.tools.map((tool, index) => (
          <AssistantTool key={tool.activityId} tool={tool} earlier={model.tools.slice(0, index)} />
        ))}
      </Assistant.Activity>
      <ActivityRetry failed={model.error} retry={model.retry} />
    </>
  );
}

/** Pages the reply created, listed after its text so the learner can open them. */
export function AssistantCreatedPages({ message }: { message: ChatMessage }) {
  const model = useToolActivity(message);

  return model.tools.map((tool) => {
    const page = createdPage(tool);

    return page && <CreatedPage key={tool.activityId} page={page} />;
  });
}

/** In-progress calls take precedence over terminal failures and cancellations. */
function activityLabel(tools: readonly Tool[]) {
  if (tools.some((tool) => tool.status === 'running')) return 'AssistantActivityRunning';

  if (tools.some((tool) => tool.status === 'cancelled')) return 'AssistantActivityStopped';

  return 'AssistantActivityCompleted';
}

/** Failed calls open on their bounded input and error so the learner sees what went wrong. */
function AssistantTool({ tool, earlier }: { tool: Tool; earlier: readonly Tool[] }) {
  const localization = useI18n();
  const { t } = localization;
  const [open, setOpen] = useState<boolean>();
  const state = statuses[tool.status];
  const identity = toolIdentity(tool);
  const input = tool.input && toolSummary(tool.input.text);
  const failed = tool.status === 'failed';

  return (
    <Assistant.Tool
      icon={<ToolIcon name={tool.toolName} />}
      label={t(identity.label)}
      detail={toolDetail(tool, earlier, localization) ?? input?.inline ?? identity.name}
      status={state.status}
      statusLabel={t(state.label)}
      time={toolElapsed(tool, localization)}
      open={open ?? failed}
      onOpenChange={setOpen}
      inputLabel={t('AssistantToolInput')}
      input={input?.lines}
      resultLabel={t(failed ? 'AssistantToolErrorLabel' : 'AssistantToolOutput')}
      result={toolOutcome(tool, localization)}
      notes={toolNotes(tool).map((note) => t(note))}
    />
  );
}

/** Known tools have a localized label; any other tool is shown by its own name. */
function toolIdentity(tool: Tool) {
  const known = assistantToolNameSchema.safeParse(tool.toolName);

  return known.success
    ? { label: toolLabels[known.data] }
    : { label: 'AssistantToolOther' as const, name: tool.toolName };
}

/** A failure explains its kind; a result is described from the call's bounded output. */
function toolOutcome(tool: Tool, localization: ReturnType<typeof useI18n>) {
  if (tool.status === 'failed') return localization.t(failures[tool.errorKind ?? 'internal']);

  return toolResult(tool, tool.output && toolSummary(tool.output.text).lines, localization);
}

/** How long a finished call ran, in tenths of a second. */
function toolElapsed(tool: Tool, { t, number }: ReturnType<typeof useI18n>) {
  if (tool.startedAtMs === undefined || tool.finishedAtMs === undefined) return undefined;

  return t('AssistantToolElapsed', {
    seconds: number(Math.max(0, Number(tool.finishedAtMs - tool.startedAtMs) / 1000), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    })
  });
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

/** The page a reply created, with the subject it was filed under and a way to open it. */
function CreatedPage({ page }: { page: NonNullable<ReturnType<typeof createdPage>> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const found = useQuery(
    orpc.projects.find.queryOptions({
      input: page.projectId ? { id: projectIdSchema.parse(BigInt(page.projectId)) } : skipToken
    })
  );
  const subject = found.data ?? undefined;

  return (
    <Assistant.ResultCard
      icon={<PageIcon aria-hidden="true" />}
      title={page.title}
      description={
        subject ? t('AssistantResultNewPage', { subject: subject.name }) : t('AssistantResultPage')
      }
      action={
        <Button
          size="sm"
          variant="secondary"
          aria-label={t('OpenPage')}
          onClick={() =>
            void navigate({ to: '/practice/study-notes/$pageId', params: { pageId: page.id } })
          }
        >
          {t('AssistantResultOpen')}
        </Button>
      }
    />
  );
}

function ToolIcon({ name }: { name: string }) {
  if (name.includes('settings')) return <SettingsIcon aria-hidden="true" />;

  if (name.includes('subject')) return <BookIcon aria-hidden="true" />;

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
