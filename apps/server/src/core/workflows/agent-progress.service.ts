import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import {
  StudyError,
  agentObservationSchema,
  agentProgressSchema,
  procedureTraceSchema
} from '@study/contracts';
import type { AgentObservation, AgentProgress, AgentProgressInput } from '@study/contracts';

import { Clock } from '../clock/clock.service.ts';
import { DatabaseService } from '../database/database.service.ts';
import type { Transaction } from '../database/database.service.ts';
import { AgentProgressRepository, toolsSchema } from './agent-progress.repository.ts';
import type { AgentRunRecord } from './agent-progress.repository.ts';
import { parseStored } from './schema-json.service.ts';

/** The step invocation an agent reports for; one run id belongs to one owner. */
export interface AgentRunOwner {
  readonly instanceId: string;
  readonly step: string;
  readonly attempt: number;
}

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
export class AgentProgressService implements OnApplicationBootstrap {
  constructor(
    private readonly database: DatabaseService,
    private readonly runs: AgentProgressRepository,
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
        this.runs.start(tx, owner, value, now);

        return;
      }

      const row = this.runs.find(tx, value.runId);

      if (
        !row ||
        row.instance_id !== owner.instanceId ||
        row.step !== owner.step ||
        Number(row.attempt) !== owner.attempt ||
        row.status !== 'running'
      )
        throw new StudyError('cancelled', 'Agent progress is no longer active');

      this.runs.update(tx, row, event, value.phase, now);
    });
  }

  /** Marks runs left running by a stopped process as cancelled, keeping their output. */
  discardInterrupted(): void {
    const now = BigInt(this.clock.now());

    this.database.transaction(['workflows'], (tx) => this.runs.interruptRunning(tx, now));
  }

  /** The newest runs of one workflow run, or of every run started for a correlation, oldest first. */
  snapshot(input: AgentProgressInput, tx?: Transaction): AgentProgress[] {
    const read = (inner: Transaction) => this.runs.read(inner, input).map(progressOf);

    return tx ? read(tx) : this.database.read(read);
  }
}
