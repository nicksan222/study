import { CompletedIcon, PendingIcon, FailedIcon } from '@study/icons';
import { assistantToolNameSchema } from '@study/server/api';
import type { AgentToolProgress, AssistantToolName, ErrorKind } from '@study/server/api';
import {
  ToolActivity,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceTitle,
  TraceIcon,
  TraceDescription
} from '@study/ui';
import type { ReactNode } from 'react';

import { aiFailures } from '#client/lib/ai-failure.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { toolLabels } from './labels';

const states = {
  running: 'AssistantToolWorking',
  completed: 'AssistantToolDone',
  failed: 'AssistantToolError',
  cancelled: 'AssistantToolCancelled'
} as const;

/** Why a tool call failed, in words that hold for any feature. */
export const toolFailures = {
  ...aiFailures,
  cancelled: 'AssistantToolFailedCancelled',
  internal: 'AssistantToolFailedInternal',
  invalid_input: 'AssistantToolFailedInvalidInput',
  not_enough: 'AssistantToolFailedNotEnough',
  not_found: 'AssistantToolFailedNotFound',
  transient: 'AssistantToolFailedTransient',
  unsupported: 'AssistantToolFailedUnsupported'
} as const satisfies Record<ErrorKind, string>;

type Tool = AgentToolProgress;

function isToolName(name: string): name is AssistantToolName {
  return assistantToolNameSchema.safeParse(name).success;
}

export function AgentToolCall({ tool, children }: { tool: Tool; children?: ReactNode }) {
  const { t, number } = useI18n();
  const key = isToolName(tool.toolName) ? toolLabels[tool.toolName] : 'AssistantToolOther';

  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine
          status={
            tool.status === 'running' ? 'running' : tool.status === 'failed' ? 'error' : undefined
          }
        >
          <TraceIcon>
            {tool.status === 'completed' ? (
              <CompletedIcon />
            ) : tool.status === 'running' ? (
              <PendingIcon />
            ) : (
              <FailedIcon />
            )}
          </TraceIcon>
          <TraceTitle>{t(key)}</TraceTitle>{' '}
          <TraceDescription accessibleOnly={tool.status === 'completed'}>
            {t(states[tool.status])}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent layout="details">
        <ToolActivity.Metadata>
          <ToolActivity.Name>{tool.toolName}</ToolActivity.Name>
          {tool.startedAtMs !== undefined && tool.finishedAtMs !== undefined && (
            <ToolActivity.Note>
              {t('AssistantToolElapsed', {
                seconds: elapsedSeconds(number, tool.startedAtMs, tool.finishedAtMs)
              })}
            </ToolActivity.Note>
          )}
        </ToolActivity.Metadata>
        <PayloadDetail label={t('AssistantToolInput')} detail={tool.input} />
        <PayloadDetail label={t('AssistantToolOutput')} detail={tool.output} />
        <ToolOutcome tool={tool} />
        {children}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function ToolOutcome({ tool }: { tool: Tool }) {
  const { t } = useI18n();

  return (
    <>
      {tool.errorKind && <ToolActivity.Note>{t(toolFailures[tool.errorKind])}</ToolActivity.Note>}
      {!tool.input && !tool.output && (
        <ToolActivity.Note>{t('AssistantToolNoDetails')}</ToolActivity.Note>
      )}
      {!tool.output && (tool.status === 'failed' || tool.status === 'cancelled') && (
        <ToolActivity.Note>{t('AssistantToolNoOutput')}</ToolActivity.Note>
      )}
    </>
  );
}

/** Tool and run payloads share one bounded, possibly truncated text presentation. */
export function PayloadDetail({ label, detail }: { label: string; detail: Tool['input'] }) {
  const { t } = useI18n();

  if (!detail) return null;

  return (
    <ToolActivity.Detail
      label={label}
      text={detail.text}
      notice={detail.truncated ? t('AssistantToolTruncated') : undefined}
    />
  );
}

export function elapsedSeconds(
  number: ReturnType<typeof useI18n>['number'],
  startedAtMs: bigint,
  finishedAtMs: bigint
) {
  return number(Math.max(0, Number(finishedAtMs - startedAtMs) / 1000), {
    maximumFractionDigits: 2
  });
}
