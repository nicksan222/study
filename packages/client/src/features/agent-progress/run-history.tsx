import type { AgentProgress } from '@study/server/api';
import {
  RunSteps,
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  ToolActivity
} from '@study/ui';
import { useState } from 'react';

import { aiFailures, needsAiSettings } from '#client/lib/ai-failure.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { runPurposeLabels } from './labels';
import { AgentToolCall, PayloadDetail, elapsedSeconds, toolFailures } from './tool-call';
import { settledAgentTool } from './tool-state';

type Run = AgentProgress;

type Node = { run: Run; index: number; parked: boolean; children: Node[] };

/** A listed step; top-level steps list their untooled sub-steps beside them, indented. */
type Step = { node: Node; nested: boolean; inner: readonly Node[] };

type ExpansionState = {
  expanded: ReadonlyMap<string, boolean>;
  change: (entries: readonly (readonly [string, boolean])[]) => void;
};

const labels = {
  running: 'workspace.state.running',
  waiting: 'workspace.state.suspended',
  completed: 'AgentActivityStepComplete',
  failed: 'AgentActivityStepFailed',
  cancelled: 'AgentActivityStepCancelled'
} as const;

/** A step is itself a model request, so losing it is the provider's silence. */
const runFailures = { ...toolFailures, transient: aiFailures.transient } as const;

/** Missing parents are expected when persisted history reaches its retention limit. */
function runTree(runs: readonly Run[]): Node[] {
  const parked = parkedRuns(runs);
  const nodes = runs.map((run, index) => ({
    run,
    index,
    parked: parked.has(run.runId),
    children: [] as Node[]
  }));
  const byId = new Map(nodes.map((node) => [node.run.runId, node]));
  const roots: Node[] = [];

  for (const node of nodes) {
    const parent = node.run.trace?.parentRunId;
    const ancestor = parent ? byId.get(parent) : undefined;
    let cursor = ancestor;
    const visited = new Set([node.run.runId]);

    while (cursor && !visited.has(cursor.run.runId)) {
      visited.add(cursor.run.runId);
      const id = cursor.run.trace?.parentRunId;

      cursor = id ? byId.get(id) : undefined;
    }

    if (ancestor && !cursor) ancestor.children.push(node);
    else roots.push(node);
  }

  return roots;
}

/**
 * The attempt whose refusal paused the work until the AI settings change, with the failed steps
 * around it. The work did not fail: it goes on from there.
 */
function parkedRuns(runs: readonly Run[]): ReadonlySet<Run['runId']> {
  const parked = new Set<Run['runId']>();
  const byId = new Map(runs.map((run) => [run.runId, run]));
  let run = runs.findLast(({ status }) => status === 'failed');

  if (run?.executionStatus !== 'suspended' || !needsAiSettings(run.failureKind)) return parked;

  while (run?.status === 'failed' && !parked.has(run.runId)) {
    parked.add(run.runId);
    run = run.trace?.parentRunId ? byId.get(run.trace.parentRunId) : undefined;
  }

  return parked;
}

function detachedChildren({ run, children }: Node) {
  return children.filter(
    (child) => !run.tools.some((tool) => tool.toolCallId === child.run.trace?.parentToolCallId)
  );
}

function listedSteps(nodes: readonly Node[], nested: boolean): Step[] {
  return nodes.flatMap((node) => {
    if (nested) return [{ node, nested, inner: detachedChildren(node) }];

    return [
      { node, nested, inner: [] },
      ...detachedChildren(node).map((child) => ({
        node: child,
        nested: true,
        inner: detachedChildren(child)
      }))
    ];
  });
}

const active = (run: Run) => run.status === 'running' || run.status === 'failed';

export function RunHistory({ runs }: { runs: readonly Run[] }) {
  const [expanded, setExpanded] = useState<ReadonlyMap<string, boolean>>(() => new Map());

  return (
    <RunStepList
      nodes={runTree(runs)}
      expansion={{
        expanded,
        change: (entries) => setExpanded((previous) => new Map([...previous, ...entries]))
      }}
    />
  );
}

function RunStepList({
  nodes,
  nested = false,
  expansion
}: {
  nodes: readonly Node[];
  nested?: boolean;
  expansion: ExpansionState;
}) {
  const steps = listedSteps(nodes, nested);
  // Work in progress opens at its deepest listed step, so a parent stays a compact summary.
  const value = steps
    .filter(
      (step) =>
        expansion.expanded.get(step.node.run.runId) ??
        (active(step.node.run) &&
          (step.nested || !detachedChildren(step.node).some((child) => active(child.run))))
    )
    .map(({ node }) => node.run.runId);

  if (!steps.length) return null;

  return (
    <RunSteps.List
      value={value}
      onValueChange={(next) =>
        expansion.change(
          steps
            .filter(({ node }) => value.includes(node.run.runId) !== next.includes(node.run.runId))
            .map(({ node }) => [node.run.runId, next.includes(node.run.runId)] as const)
        )
      }
    >
      {steps.map((step) => (
        <RunStep key={step.node.run.runId} step={step} expansion={expansion} />
      ))}
    </RunSteps.List>
  );
}

function RunStep({ step, expansion }: { step: Step; expansion: ExpansionState }) {
  const { t } = useI18n();
  const { node, nested, inner } = step;
  const { run, children, index } = node;
  const status = node.parked ? 'waiting' : run.status;
  const trace = run.trace;
  const title = trace
    ? t(runPurposeLabels[trace.purpose])
    : t('AgentActivityStep', { number: index + 1 });
  const hasWork = run.tools.length > 0 || inner.length > 0;

  return (
    <RunSteps.Step value={run.runId} nested={nested}>
      <RunSteps.Trigger title={title} status={status} statusLabel={t(labels[status])} />
      <RunSteps.Details>
        <TraceCollapsible>
          <RunSteps.Facts>
            <RunFacts run={run} />
            {(hasRunDetails(run) || hasWork) && (
              <TraceCollapsibleTrigger>{t('AgentRunDetails')}</TraceCollapsibleTrigger>
            )}
          </RunSteps.Facts>
          <TraceCollapsibleContent layout="details">
            <RunPayload run={run} />
            {hasWork && (
              <Trace>
                {run.tools.map((tool) => (
                  <AgentToolCall key={tool.toolCallId} tool={settledAgentTool(tool, run)}>
                    <RunStepList
                      nested
                      expansion={expansion}
                      nodes={children.filter(
                        (child) => child.run.trace?.parentToolCallId === tool.toolCallId
                      )}
                    />
                  </AgentToolCall>
                ))}
                <RunStepList nested nodes={inner} expansion={expansion} />
              </Trace>
            )}
          </TraceCollapsibleContent>
        </TraceCollapsible>
      </RunSteps.Details>
    </RunSteps.Step>
  );
}

function RunFacts({ run }: { run: Run }) {
  const { t, number } = useI18n();
  const trace = run.trace;
  const duration =
    trace?.finishedAtMs === undefined
      ? undefined
      : elapsedSeconds(number, trace.startedAtMs, trace.finishedAtMs);

  return (
    <>
      {trace && (
        <RunSteps.Fact>{t('AgentRunAttempt', { attempt: number(trace.attempt) })}</RunSteps.Fact>
      )}
      {duration !== undefined && (
        <RunSteps.Fact>{t('AssistantToolElapsed', { seconds: duration })}</RunSteps.Fact>
      )}
      {run.usage && run.usage.requests > 0 && (
        <RunSteps.Fact>
          {t('AgentRunUsage', {
            input: number(run.usage.input),
            output: number(run.usage.output),
            requests: number(run.usage.requests)
          })}
        </RunSteps.Fact>
      )}
    </>
  );
}

function hasRunDetails(run: Run) {
  return Boolean(run.trace?.input || run.trace?.output || run.text || run.failureKind);
}

function RunPayload({ run }: { run: Run }) {
  const { t } = useI18n();
  const trace = run.trace;
  const output = trace?.output ?? (run.text ? { text: run.text, truncated: false } : undefined);

  return (
    <>
      <PayloadDetail label={t('AssistantToolInput')} detail={trace?.input} />
      <PayloadDetail label={t('AssistantToolOutput')} detail={output} />
      {run.failureKind && <ToolActivity.Note>{t(runFailures[run.failureKind])}</ToolActivity.Note>}
    </>
  );
}
