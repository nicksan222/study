import {
  BookIcon,
  CodeIcon,
  CollapseIcon,
  DocumentSourceIcon,
  ExpandIcon,
  OpenIcon,
  PageIcon,
  SearchIcon,
  SettingsIcon,
  WorkActivityIcon
} from '@study/icons';
import { assistantToolNameSchema, projectIdSchema } from '@study/server/api';
import type { AgentToolProgress, ChatMessage, ErrorKind } from '@study/server/api';
import {
  Assistant,
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuTrigger,
  RetryButton,
  ToolActivity
} from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { appUrl, deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { toolLabels } from '../agent-progress';
import { CopySubmenu } from '../note-workspace/copy-submenu';
import { CodeRunDetails } from './code-run';
import { codeRun, createdPage, toolDetail, toolResult, toolSummary } from './tool-details';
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
  const [expanded, setExpanded] = useState<ReadonlyMap<string, boolean>>(new Map());

  if (!model.tools.length) return <ActivityRetry failed={model.error} retry={model.retry} />;

  const running = model.tools.some((tool) => tool.status === 'running');
  // A call no one has toggled starts open only when it failed.
  const isOpen = (tool: (typeof model.tools)[number]) =>
    expanded.get(tool.activityId) ?? tool.status === 'failed';
  const setAll = (open: boolean) =>
    setExpanded(new Map(model.tools.map((tool) => [tool.activityId, open])));

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger render={<div />} onContextMenu={deferContextMenu}>
          <Assistant.Activity
            status={running ? 'running' : 'done'}
            label={t(activityLabel(model.tools), { count: model.tools.length })}
          >
            {model.tools.map((tool, index) => (
              <AssistantTool
                key={tool.activityId}
                tool={tool}
                earlier={model.tools.slice(0, index)}
                open={isOpen(tool)}
                onOpenChange={(open) =>
                  setExpanded((current) => new Map(current).set(tool.activityId, open))
                }
              />
            ))}
          </Assistant.Activity>
        </ContextMenuTrigger>
        <ContextMenuPopup>
          <ContextMenuItem disabled={model.tools.every(isOpen)} onClick={() => setAll(true)}>
            <ExpandIcon aria-hidden="true" />
            {t('AssistantToolsExpandAll')}
          </ContextMenuItem>
          <ContextMenuItem disabled={!model.tools.some(isOpen)} onClick={() => setAll(false)}>
            <CollapseIcon aria-hidden="true" />
            {t('AssistantToolsCollapseAll')}
          </ContextMenuItem>
        </ContextMenuPopup>
      </ContextMenu>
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
function AssistantTool({
  tool,
  earlier,
  open,
  onOpenChange
}: {
  tool: Tool;
  earlier: readonly Tool[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const localization = useI18n();
  const { t } = localization;
  const state = statuses[tool.status];
  const identity = toolIdentity(tool);
  const input = tool.input && toolSummary(tool.input.text);
  const failed = tool.status === 'failed';
  const run = codeRun(tool);
  const outcome = toolOutcome(tool, localization);

  return (
    <Assistant.Tool
      icon={<ToolIcon name={tool.toolName} />}
      label={t(identity.label)}
      detail={toolDetail(tool, earlier, localization) ?? input?.inline ?? identity.name}
      status={state.status}
      statusLabel={t(state.label)}
      time={toolElapsed(tool, localization)}
      open={open}
      onOpenChange={onOpenChange}
      inputLabel={t('AssistantToolInput')}
      input={input?.lines}
      resultLabel={t(failed ? 'AssistantToolErrorLabel' : 'AssistantToolOutput')}
      result={outcome}
      notes={toolNotes(tool).map((note) => t(note))}
    >
      {run && <CodeRunDetails run={run} failure={failed ? outcome : undefined} />}
    </Assistant.Tool>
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
  const router = useRouter();
  const location = { to: '/practice/study-notes/$pageId', params: { pageId: page.id } } as const;
  const open = () => void navigate(location);
  const found = useQuery(
    orpc.projects.find.queryOptions({
      input: page.projectId ? { id: projectIdSchema.parse(BigInt(page.projectId)) } : skipToken
    })
  );
  const subject = found.data ?? undefined;

  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div />} onContextMenu={deferContextMenu}>
        <Assistant.ResultCard
          icon={<PageIcon aria-hidden="true" />}
          title={page.title}
          description={
            subject
              ? t('AssistantResultNewPage', { subject: subject.name })
              : t('AssistantResultPage')
          }
          action={
            <Button size="sm" variant="secondary" aria-label={t('OpenPage')} onClick={open}>
              {t('AssistantResultOpen')}
            </Button>
          }
        />
      </ContextMenuTrigger>
      <ContextMenuPopup>
        <ContextMenuItem onClick={open}>
          <OpenIcon aria-hidden="true" />
          {t('OpenPage')}
        </ContextMenuItem>
        <CopySubmenu
          choices={[
            { label: 'CopyLink', value: appUrl(router.buildLocation(location).href) },
            { label: 'CopyTitle', value: page.title }
          ]}
        />
      </ContextMenuPopup>
    </ContextMenu>
  );
}

function ToolIcon({ name }: { name: string }) {
  if (name.includes('settings')) return <SettingsIcon aria-hidden="true" />;

  if (name.includes('subject')) return <BookIcon aria-hidden="true" />;

  if (name === 'run_code') return <CodeIcon aria-hidden="true" />;

  if (name.startsWith('list_') || name.startsWith('find_'))
    return <SearchIcon aria-hidden="true" />;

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
