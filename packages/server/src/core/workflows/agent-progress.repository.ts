import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  agentProgressLimit,
  agentToolProgressSchema,
  procedureTraceSchema
} from '../../workflows/dto/agent-progress.dto.ts';
import type {
  AgentObservation,
  AgentProgressInput,
  AgentToolProgress
} from '../../workflows/dto/agent-progress.dto.ts';
import type { Transaction } from '../database/database.service.ts';
import { executionEventCorrelationId } from '../database/execution-event-sql.ts';
import {
  aiUsage,
  desc,
  eq,
  inArray,
  sql,
  workflow_agent_runs,
  workflow_instances
} from '../database/index.ts';
import type {
  AgentRunRecord,
  AgentRunRow,
  AgentRunUpdate
} from './agent-progress.repository.types.ts';
import type { AgentRunOwner } from './agent-progress.service.types.ts';
import { executionStatus } from './execution-status.ts';
import { parseStored, stringify } from './schema-json.service.ts';

export const toolsSchema = z.array(agentToolProgressSchema);

function toolsAfter(
  stored: string,
  event: Extract<AgentRunUpdate, { type: 'tool-start' | 'tool-finish' }>,
  now: bigint
) {
  const tools: AgentToolProgress[] = parseStored(toolsSchema, stored);
  const index = tools.findIndex((tool) => tool.toolCallId === event.toolCallId);
  const existing = tools[index];
  const tool = toolObservation(existing, event, now);

  if (index < 0) tools.push(tool);
  else tools[index] = tool;

  return stringify(tools);
}

function toolObservation(
  existing: AgentToolProgress | undefined,
  event: Extract<AgentRunUpdate, { type: 'tool-start' | 'tool-finish' }>,
  now: bigint
): AgentToolProgress {
  const base = { ...existing, toolCallId: event.toolCallId, toolName: event.toolName };
  const startedAtMs = existing?.startedAtMs ?? now;

  if (event.type === 'tool-start')
    return { ...base, startedAtMs, input: event.input, status: 'running' };

  return {
    ...base,
    startedAtMs: event.startedAtMs ?? startedAtMs,
    finishedAtMs: event.finishedAtMs ?? now,
    output: event.output,
    errorKind: event.errorKind,
    status:
      event.outcome === 'success'
        ? 'completed'
        : event.outcome === 'cancelled'
          ? 'cancelled'
          : 'failed'
  };
}

/** Terminal updates close the trace; other updates leave it untouched. */
function traceAfter(stored: string | null, event: AgentRunUpdate, now: bigint): string | null {
  if (!stored || (event.type !== 'complete' && event.type !== 'failed')) return stored;

  return stringify({
    ...parseStored(procedureTraceSchema, stored),
    finishedAtMs: now,
    ...(event.type === 'complete' && event.output ? { output: event.output } : {})
  });
}

function changes(row: AgentRunRow, event: AgentRunUpdate, now: bigint) {
  const update: Partial<typeof workflow_agent_runs.$inferInsert> = {
    revision: Number(row.revision) + 1,
    updated_at: Number(now),
    trace: traceAfter(row.trace, event, now)
  };

  switch (event.type) {
    case 'text-delta':
      return { ...update, text: sql`${workflow_agent_runs.text} || ${event.text}` };
    case 'complete':
      return { ...update, status: 'completed' as const };
    case 'failed':
      return {
        ...update,
        status: event.kind === 'cancelled' ? ('cancelled' as const) : ('failed' as const),
        failure_kind: event.kind
      };
    case 'tool-start':
    case 'tool-finish':
      return { ...update, tools: toolsAfter(row.tools, event, now) };
  }
}

function interrupted(tools: string, at: bigint): string {
  return stringify(
    parseStored(toolsSchema, tools).map((tool) =>
      tool.status === 'running'
        ? {
            ...tool,
            status: 'cancelled' as const,
            errorKind: 'cancelled' as const,
            finishedAtMs: at
          }
        : tool
    )
  );
}

/** Agent output of workflow steps, one row per agent run. */
@Injectable()
export class AgentProgressRepository {
  /** Replaces the observation's run with a fresh running one owned by `owner`. */
  async start(
    tx: Transaction,
    owner: AgentRunOwner,
    value: AgentObservation,
    at: bigint
  ): Promise<void> {
    await tx.orm
      .delete(workflow_agent_runs)
      .where(eq(workflow_agent_runs.run_id, value.runId))
      .run();
    await tx.orm
      .insert(workflow_agent_runs)
      .values({
        run_id: value.runId,
        instance_id: owner.instanceId,
        step: owner.step,
        attempt: owner.attempt,
        agent_id: value.agentId,
        phase: value.phase ?? 'generating',
        mode: value.mode,
        status: 'running',
        trace: value.trace ? stringify(value.trace) : null,
        revision: 0,
        updated_at: Number(at)
      })
      .run();
  }

  async find(tx: Transaction, runId: string): Promise<AgentRunRow | undefined> {
    return tx.orm
      .select()
      .from(workflow_agent_runs)
      .where(eq(workflow_agent_runs.run_id, runId))
      .get();
  }

  async update(
    tx: Transaction,
    row: AgentRunRow,
    event: AgentRunUpdate,
    phase: AgentRunRow['phase'] | undefined,
    at: bigint
  ): Promise<void> {
    await tx.orm
      .update(workflow_agent_runs)
      .set({ ...changes(row, event, at), ...(phase ? { phase } : {}) })
      .where(eq(workflow_agent_runs.run_id, row.run_id))
      .run();
  }

  /** Cancels every running run and its running tool calls, keeping their output. */
  async interruptRunning(tx: Transaction, at: bigint): Promise<void> {
    const rows = await tx.orm
      .select()
      .from(workflow_agent_runs)
      .where(eq(workflow_agent_runs.status, 'running'))
      .all();

    for (const row of rows)
      await tx.orm
        .update(workflow_agent_runs)
        .set({
          ...changes(row, { type: 'failed', kind: 'cancelled' }, at),
          tools: interrupted(row.tools, at)
        })
        .where(eq(workflow_agent_runs.run_id, row.run_id))
        .run();
  }

  /** The newest runs of one workflow run, or of every run started for a correlation, oldest first. */
  async read(tx: Transaction, input: AgentProgressInput): Promise<AgentRunRecord[]> {
    const rows = await tx.orm
      .select({ run: workflow_agent_runs, instance: workflow_instances })
      .from(workflow_agent_runs)
      .innerJoin(workflow_instances, eq(workflow_agent_runs.instance_id, workflow_instances.id))
      .where(
        'executionId' in input
          ? eq(workflow_instances.id, input.executionId)
          : eq(executionEventCorrelationId(workflow_instances.input), input.correlationId)
      )
      .orderBy(
        desc(workflow_instances.created_at),
        desc(workflow_instances.id),
        desc(sql`${workflow_agent_runs}.rowid`)
      )
      .limit(agentProgressLimit)
      .all();
    const usage = new Map(
      (
        await this.usage(
          tx,
          rows.map(({ run }) => run.run_id)
        )
      ).map(({ runId, ...counts }) => [runId, counts] as const)
    );

    return rows.reverse().map(({ run, instance }) => ({
      run,
      executionStatus: executionStatus(instance.status, Number(instance.cancel_requested) === 1),
      usage: usage.get(run.run_id) ?? { input: 0, output: 0, requests: 0 }
    }));
  }

  private async usage(tx: Transaction, runIds: readonly string[]) {
    if (!runIds.length) return [];

    return tx.orm
      .select({
        runId: aiUsage.runId,
        input: sql<number>`sum(${aiUsage.input})`.mapWith(Number),
        output: sql<number>`sum(${aiUsage.output})`.mapWith(Number),
        requests: sql<number>`count(*)`.mapWith(Number)
      })
      .from(aiUsage)
      .where(inArray(aiUsage.runId, [...runIds]))
      .groupBy(aiUsage.runId)
      .all();
  }
}
