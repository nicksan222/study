import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { WorkflowStatus } from '@nestjs/workflows';
import {
  StudyError,
  agentObservationSchema,
  agentProgressLimit,
  agentProgressSchema,
  agentToolProgressSchema,
  procedureTraceSchema
} from '@study/contracts';
import type {
  AgentObservation,
  AgentProgress,
  AgentProgressInput,
  AgentToolProgress,
  ExecutionStatus
} from '@study/contracts';
import {
  aiUsage,
  and,
  desc,
  eq,
  inArray,
  sql,
  workflow_agent_runs,
  workflow_instances
} from '@study/db';
import { z } from 'zod';

import { Clock } from '../clock/clock.service.ts';
import { DatabaseService } from '../database/database.service.ts';
import type { Transaction } from '../database/database.service.ts';
import { parseStored, stringify } from './schema-json.ts';

const toolsSchema = z.array(agentToolProgressSchema);

type Update = Exclude<AgentObservation['event'], { type: 'start' }>;

type Row = typeof workflow_agent_runs.$inferSelect;

/** The step invocation an agent reports for; one run id belongs to one owner. */
export interface AgentRunOwner {
  readonly instanceId: string;
  readonly step: string;
  readonly attempt: number;
}

/** Public execution status of a workflow run. */
export function executionStatusOf(instance: {
  readonly status: WorkflowStatus;
  readonly cancelRequested: boolean;
}): ExecutionStatus {
  switch (instance.status) {
    case 'pending':
    case 'running':
    case 'compensating':
      return instance.cancelRequested ? 'cancelling' : 'running';
    case 'suspended':
      return instance.cancelRequested ? 'cancelling' : 'suspended';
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
  event: Extract<Update, { type: 'tool-start' | 'tool-finish' }>,
  now: bigint
) {
  const tools: AgentToolProgress[] = parseStored(toolsSchema, stored);
  const index = tools.findIndex((tool) => tool.toolCallId === event.toolCallId);
  const previous = tools[index];
  const tool: AgentToolProgress = {
    ...previous,
    toolCallId: event.toolCallId,
    toolName: event.toolName,
    startedAtMs: previous?.startedAtMs ?? now,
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
function traceAfter(stored: string | null, event: Update, now: bigint): string | null {
  if (!stored || (event.type !== 'complete' && event.type !== 'failed')) return stored;

  return stringify({
    ...parseStored(procedureTraceSchema, stored),
    finishedAtMs: now,
    ...(event.type === 'complete' && event.output ? { output: event.output } : {})
  });
}

function changes(row: Pick<Row, 'revision' | 'tools' | 'trace'>, event: Update, now: bigint) {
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

/**
 * Reconnectable agent output for workflow steps. Each accepted observation commits a new
 * revision, so live viewers refresh from the change feed and late viewers read the snapshot.
 */
@Injectable()
export class AgentProgressService implements OnApplicationBootstrap {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock
  ) {}

  onApplicationBootstrap(): void {
    this.discardInterrupted();
  }

  /**
   * Records one observation. `start` replaces the run; later updates are accepted only while the
   * same owner's run is still running, and otherwise fail with `cancelled`.
   */
  observe(owner: AgentRunOwner, observation: AgentObservation): void {
    const value = agentObservationSchema.parse(observation);
    const event = value.event;
    const now = BigInt(this.clock.now());

    this.database.transaction(['workflows'], (tx) => {
      if (event.type === 'start') {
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
            updated_at: Number(now)
          })
          .run();

        return;
      }

      const row = tx.orm
        .select()
        .from(workflow_agent_runs)
        .where(eq(workflow_agent_runs.run_id, value.runId))
        .get();

      if (
        !row ||
        row.instance_id !== owner.instanceId ||
        row.step !== owner.step ||
        Number(row.attempt) !== owner.attempt ||
        row.status !== 'running'
      )
        throw new StudyError('cancelled', 'Agent progress is no longer active');

      tx.orm
        .update(workflow_agent_runs)
        .set({ ...changes(row, event, now), ...(value.phase ? { phase: value.phase } : {}) })
        .where(eq(workflow_agent_runs.run_id, value.runId))
        .run();
    });
  }

  /** Marks runs left running by a stopped process as cancelled, keeping their output. */
  discardInterrupted(): void {
    const now = BigInt(this.clock.now());

    this.database.transaction(['workflows'], (tx) => {
      for (const row of tx.orm
        .select()
        .from(workflow_agent_runs)
        .where(eq(workflow_agent_runs.status, 'running'))
        .all())
        tx.orm
          .update(workflow_agent_runs)
          .set({
            ...changes(row, { type: 'failed', kind: 'cancelled' }, now),
            tools: stringify(
              parseStored(toolsSchema, row.tools).map((tool) =>
                tool.status === 'running'
                  ? {
                      ...tool,
                      status: 'cancelled' as const,
                      errorKind: 'cancelled' as const,
                      finishedAtMs: now
                    }
                  : tool
              )
            )
          })
          .where(eq(workflow_agent_runs.run_id, row.run_id))
          .run();
    });
  }

  /** The newest runs of one workflow run, or of every run started for a correlation, oldest first. */
  snapshot(input: AgentProgressInput, tx?: Transaction): AgentProgress[] {
    return tx ? this.read(tx, input) : this.database.read((read) => this.read(read, input));
  }

  private read(tx: Transaction, input: AgentProgressInput): AgentProgress[] {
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
      rows.length
        ? tx.orm
            .select({
              runId: aiUsage.runId,
              input: sql<number>`sum(${aiUsage.input})`.mapWith(Number),
              output: sql<number>`sum(${aiUsage.output})`.mapWith(Number),
              requests: sql<number>`count(*)`.mapWith(Number)
            })
            .from(aiUsage)
            .where(
              and(
                inArray(
                  aiUsage.runId,
                  rows.map(({ run }) => run.run_id)
                )
              )
            )
            .groupBy(aiUsage.runId)
            .all()
            .map(({ runId, ...counts }) => [runId, counts] as const)
        : []
    );

    return rows.reverse().map(({ run, instance }) =>
      agentProgressSchema.parse({
        runId: run.run_id,
        executionId: run.instance_id,
        executionStatus: executionStatusOf({
          status: instance.status,
          cancelRequested: Number(instance.cancel_requested) === 1
        }),
        agentId: run.agent_id,
        ...(run.trace ? { trace: parseStored(procedureTraceSchema, run.trace) } : {}),
        usage: usage.get(run.run_id) ?? { input: 0, output: 0, requests: 0 },
        phase: run.phase,
        mode: run.mode,
        status: run.status,
        failureKind: run.failure_kind,
        text: run.text,
        tools: parseStored(toolsSchema, run.tools),
        revision: BigInt(run.revision),
        updatedAtMs: BigInt(run.updated_at)
      })
    );
  }
}
