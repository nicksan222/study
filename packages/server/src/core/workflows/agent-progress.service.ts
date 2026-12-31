import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { isWorkflowInterrupt } from '@nestjs/workflows';

import { StudyError } from '#api/errors';
import { Clock } from '#core/clock';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';
import { traceDetail } from '#core/observability';
import {
  agentObservationSchema,
  agentProgressSchema,
  agentRunIdSchema,
  procedureTraceSchema
} from '#workflows/api';
import type { AgentObservation, AgentProgress, AgentProgressInput } from '#workflows/api';

import { AgentProgressRepository, toolsSchema } from './agent-progress.repository.ts';
import type { AgentRunRecord } from './agent-progress.repository.types.ts';
import type {
  AgentRunOwner,
  ProcedureObservation,
  StepRun
} from './agent-progress.service.types.ts';
import { parseStored } from './schema-json.service.ts';

export type { AgentRunOwner, StepRun } from './agent-progress.service.types.ts';

function progressOf({ run, executionStatus, usage }: AgentRunRecord): AgentProgress {
  return agentProgressSchema.parse({
    runId: run.run_id,
    executionId: run.instance_id,
    executionStatus,
    agentId: run.agent_id,
    ...(run.trace ? { trace: parseStored(procedureTraceSchema, run.trace) } : {}),
    usage,
    phase: run.phase,
    mode: run.mode,
    status: run.status,
    failureKind: run.failure_kind,
    text: run.text,
    tools: parseStored(toolsSchema, run.tools),
    revision: BigInt(run.revision),
    updatedAtMs: BigInt(run.updated_at)
  });
}

/**
 * Reconnectable agent output for workflow steps. Each accepted observation commits a new
 * revision, so live viewers refresh from the change feed and late viewers read the snapshot.
 */
@Injectable()
export class AgentProgressService implements OnModuleInit {
  constructor(
    private readonly database: DatabaseService,
    private readonly runs: AgentProgressRepository,
    private readonly clock: Clock
  ) {}

  async onModuleInit(): Promise<void> {
    await this.discardInterrupted();
  }

  /**
   * Records one observation. `start` replaces the run; later updates are accepted only while the
   * same owner's run is still running, and otherwise fail with `cancelled`.
   */
  async observe(owner: AgentRunOwner, observation: AgentObservation): Promise<void> {
    const value = agentObservationSchema.parse(observation);
    const event = value.event;
    const now = BigInt(this.clock.now());

    await this.database.transaction(['workflows'], async (tx) => {
      if (event.type === 'start') {
        await this.runs.start(tx, owner, value, now);

        return;
      }

      const row = await this.runs.find(tx, value.runId);

      if (
        !row ||
        row.instance_id !== owner.instanceId ||
        row.step !== owner.step ||
        Number(row.attempt) !== owner.attempt ||
        row.status !== 'running'
      )
        throw new StudyError('cancelled', 'Agent progress attempt is inactive');

      await this.runs.update(tx, row, event, value.phase, now);
    });
  }

  /** Records a real procedure attempt without retaining its raw inputs or results. */
  async traceProcedure<T>(
    owner: AgentRunOwner,
    options: ProcedureObservation<T>,
    work: () => T | Promise<T>
  ): Promise<T> {
    const observation = {
      runId: options.runId,
      agentId: options.purpose,
      mode: 'object' as const
    };

    await this.observe(owner, {
      ...observation,
      trace: {
        kind: 'procedure',
        parentRunId: options.parentRunId ?? null,
        purpose: options.purpose,
        attempt: owner.attempt,
        startedAtMs: BigInt(this.clock.now()),
        ...(options.inputSummary === undefined ? {} : { input: traceDetail(options.inputSummary) })
      },
      event: { type: 'start' }
    });

    let value: T;

    try {
      value = await work();
    } catch (error) {
      if (isWorkflowInterrupt(error)) throw error;

      await this.observe(owner, {
        ...observation,
        event: { type: 'failed', kind: error instanceof StudyError ? error.kind : 'internal' }
      });

      throw error;
    }

    await this.observe(owner, {
      ...observation,
      event: {
        type: 'complete',
        ...(options.outputSummary ? { output: traceDetail(options.outputSummary(value)) } : {})
      }
    });

    return value;
  }

  /**
   * Records one workflow step as a procedure below `parentRunId`, and hands the work what its
   * agents need to report themselves below that step.
   */
  async traceStep<T>(
    owner: AgentRunOwner,
    signal: AbortSignal,
    options: Omit<ProcedureObservation<T>, 'runId'>,
    work: (run: StepRun) => Promise<T>
  ): Promise<T> {
    const { instanceId, step, attempt } = owner;
    const runId = agentRunIdSchema.parse(`${instanceId}:${step}:${attempt}`);
    const observe = async (event: AgentObservation) =>
      this.observe(owner, {
        ...event,
        ...(event.trace && !event.trace.parentRunId
          ? { trace: { ...event.trace, parentRunId: runId } }
          : {})
      });

    return this.traceProcedure(owner, { ...options, runId }, async () =>
      work({ signal, attempt, purpose: options.purpose, observe })
    );
  }

  /** Marks runs left running by a stopped process as cancelled, keeping their output. */
  async discardInterrupted(): Promise<void> {
    const now = BigInt(this.clock.now());

    await this.database.transaction(['workflows'], (tx) => this.runs.interruptRunning(tx, now));
  }

  /** The newest runs of one workflow run, or of every run started for a correlation, oldest first. */
  async snapshot(input: AgentProgressInput, tx?: Transaction): Promise<AgentProgress[]> {
    const read = async (inner: Transaction) => (await this.runs.read(inner, input)).map(progressOf);

    return tx ? await read(tx) : await this.database.read(read);
  }
}
