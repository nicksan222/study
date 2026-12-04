import { Injectable } from '@nestjs/common';
import type { WorkflowStatus } from '@nestjs/workflows';
import {
  agentProgressLimit,
  agentToolProgressSchema,
  procedureTraceSchema
} from '@study/contracts';
import type {
  AgentObservation,
  AgentProgressInput,
  AgentToolProgress,
  ExecutionStatus
} from '@study/contracts';
import {
  aiUsage,
  desc,
  eq,
  inArray,
  sql,
  workflow_agent_runs,
  workflow_instances
} from '@study/db';
import { z } from 'zod';

import type { Transaction } from '../database/database.service.ts';
import type { AgentRunOwner } from './agent-progress.service.ts';
import { parseStored, stringify } from './schema-json.service.ts';

export const toolsSchema = z.array(agentToolProgressSchema);

export type AgentUpdate = Exclude<AgentObservation['event'], { type: 'start' }>;

export type AgentRunRow = typeof workflow_agent_runs.$inferSelect;

/** One stored run with its workflow run's public status and summed model usage. */
export interface AgentRunRecord {
  readonly run: AgentRunRow;
  readonly executionStatus: ExecutionStatus;
  readonly usage: { readonly input: number; readonly output: number; readonly requests: number };
}

function executionStatusOf(status: WorkflowStatus, cancelRequested: boolean): ExecutionStatus {
  switch (status) {
    case 'pending':
    case 'running':
    case 'compensating':
      return cancelRequested ? 'cancelling' : 'running';
    case 'suspended':
      return cancelRequested ? 'cancelling' : 'suspended';
    case 'cancelled':
      return 'cancelled';
    case 'completed':
    case 'failed':
    case 'compensation_failed':
      return 'completed';
  }
}

function toolsAfter(
  stored: string,
  event: Extract<AgentUpdate, { type: 'tool-start' | 'tool-finish' }>,
  now: bigint
) {
  const tools: AgentToolProgress[] = parseStored(toolsSchema, stored);
  const index = tools.findIndex((tool) => tool.toolCallId === event.toolCallId);
  const existing = tools[index];
  const tool: AgentToolProgress = {
    ...existing,
    toolCallId: event.toolCallId,
    toolName: event.toolName,
    startedAtMs: existing?.startedAtMs ?? now,
    ...(event.type === 'tool-start'
      ? { input: event.input }
      : { output: event.output, errorKind: event.errorKind, finishedAtMs: now }),
    status:
      event.type === 'tool-start'
        ? 'running'
        : event.outcome === 'success'
          ? 'completed'
          : event.outcome === 'cancelled'
            ? 'cancelled'
            : 'failed'
  };

  if (index < 0) tools.push(tool);
  else tools[index] = tool;

  return stringify(tools);
}

/** Terminal updates close the trace; other updates leave it untouched. */
function traceAfter(stored: string | null, event: AgentUpdate, now: bigint): string | null {
  if (!stored || (event.type !== 'complete' && event.type !== 'failed')) return stored;

  return stringify({
    ...parseStored(procedureTraceSchema, stored),
    finishedAtMs: now,
    ...(event.type === 'complete' && event.output ? { output: event.output } : {})
  });
}

function changes(row: AgentRunRow, event: AgentUpdate, now: bigint) {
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
  start(tx: Transaction, owner: AgentRunOwner, value: AgentObservation, at: bigint): void {
    tx.orm.delete(workflow_agent_runs).where(eq(workflow_agent_runs.run_id, value.runId)).run();
    tx.orm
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

  find(tx: Transaction, runId: string): AgentRunRow | undefined {
    return tx.orm
      .select()
      .from(workflow_agent_runs)
      .where(eq(workflow_agent_runs.run_id, runId))
      .get();
  }

  update(
    tx: Transaction,
    row: AgentRunRow,
    event: AgentUpdate,
    phase: AgentRunRow['phase'] | undefined,
    at: bigint
  ): void {
    tx.orm
      .update(workflow_agent_runs)
      .set({ ...changes(row, event, at), ...(phase ? { phase } : {}) })
      .where(eq(workflow_agent_runs.run_id, row.run_id))
      .run();
  }

  /** Cancels every running run and its running tool calls, keeping their output. */
  interruptRunning(tx: Transaction, at: bigint): void {
    const rows = tx.orm
      .select()
      .from(workflow_agent_runs)
      .where(eq(workflow_agent_runs.status, 'running'))
      .all();

    for (const row of rows)
      tx.orm
        .update(workflow_agent_runs)
        .set({
          ...changes(row, { type: 'failed', kind: 'cancelled' }, at),
          tools: interrupted(row.tools, at)
        })
        .where(eq(workflow_agent_runs.run_id, row.run_id))
        .run();
  }

  /** The newest runs of one workflow run, or of every run started for a correlation, oldest first. */
  read(tx: Transaction, input: AgentProgressInput): AgentRunRecord[] {
    const rows = tx.orm
      .select({ run: workflow_agent_runs, instance: workflow_instances })
      .from(workflow_agent_runs)
      .innerJoin(workflow_instances, eq(workflow_agent_runs.instance_id, workflow_instances.id))
      .where(
        'executionId' in input
          ? eq(workflow_instances.id, input.executionId)
          : eq(
              sql<string>`json_extract(${workflow_instances.input}, '$.event.correlationId')`,
              input.correlationId
            )
      )
      .orderBy(
        desc(workflow_instances.created_at),
        desc(workflow_instances.id),
        desc(sql`${workflow_agent_runs}.rowid`)
      )
      .limit(agentProgressLimit)
      .all();
    const usage = new Map(
      this.usage(
        tx,
        rows.map(({ run }) => run.run_id)
      ).map(({ runId, ...counts }) => [runId, counts] as const)
    );

    return rows.reverse().map(({ run, instance }) => ({
      run,
      executionStatus: executionStatusOf(instance.status, Number(instance.cancel_requested) === 1),
      usage: usage.get(run.run_id) ?? { input: 0, output: 0, requests: 0 }
    }));
  }

  private usage(tx: Transaction, runIds: readonly string[]) {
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
