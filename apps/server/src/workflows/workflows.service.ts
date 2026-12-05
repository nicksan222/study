import { Injectable } from '@nestjs/common';
import { WorkflowFailedError } from '@nestjs/workflows';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { AgentProgressService } from '#core/workflows/agent-progress.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import { StudyError } from '../api/errors.ts';
import type { WorkflowEvent } from '../api/events.ts';
import type { AgentProgress, AgentProgressInput } from './dto/agent-progress.dto.ts';
import type { CancelExecutionInput } from './dto/execution-inputs.dto.ts';
import type { ExecutionsInput, ExecutionsPage } from './dto/execution-page.dto.ts';
import type { Execution, ExecutionId } from './entities/execution.entity.ts';
import * as featureErrors from './errors.ts';
import { WorkflowsRepository } from './workflows.repository.ts';

const correlationPage = 100;

/** Reads and steers workflow runs, and fences the runs of retired correlations. */
@Injectable()
export class WorkflowsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: WorkflowsRepository,
    private readonly control: WorkflowControlService,
    private readonly progress: AgentProgressService,
    private readonly retirement: WorkflowRetirementService
  ) {}

  agentProgress(input: AgentProgressInput): AgentProgress[] {
    return this.progress.snapshot(input);
  }

  execution(id: ExecutionId): Execution {
    return this.database.read((tx) => this.repository.execution(tx, id));
  }

  executions(input: ExecutionsInput): ExecutionsPage {
    return this.database.read((tx) => {
      const items = this.repository.executions(tx, input);
      const last = items.at(-1);
      const cursor = last ? { id: last.id, createdAtMs: last.createdAtMs } : null;
      const more =
        cursor && items.length === input.limit
          ? this.repository.executions(tx, { ...input, before: cursor, limit: 1 })
          : [];

      return { items, next: more.length ? cursor : null };
    });
  }

  /** `safe` cancels cooperatively and compensates; `unsafe` stops the run where it is. */
  async cancelExecution({ id, mode }: CancelExecutionInput): Promise<Execution> {
    const execution = this.execution(id);

    if (!execution.canCancel) throw featureErrors.invalidInput();

    await (mode === 'safe' ? this.control.cancel(id) : this.control.terminate(id));

    return this.execution(id);
  }

  executionInTransaction(tx: Transaction, id: ExecutionId): Execution {
    return this.repository.execution(tx, id);
  }

  /** Every run started for a correlation, or for one of its events, newest first. */
  correlatedExecutions(tx: Transaction, correlationId: string, eventId?: string): Execution[] {
    const rows: Execution[] = [];

    let before: ExecutionsInput['before'];

    for (;;) {
      const page = this.repository.executions(tx, {
        correlationId,
        ...(eventId === undefined ? {} : { eventId }),
        limit: correlationPage,
        ...(before === undefined ? {} : { before })
      });
      const last = page.at(-1);

      rows.push(...page);

      if (page.length < correlationPage || !last) return rows;

      before = { id: last.id, createdAtMs: last.createdAtMs };
    }
  }

  /** Whether the runs of one `operationId/attempt` event exist and have all finished. */
  attemptTerminal(tx: Transaction, operationId: string, attempt: number): boolean {
    const runs = this.correlatedExecutions(tx, operationId, `${operationId}/${attempt}`);

    return (
      runs.length > 0 &&
      runs.every((run) => run.status === 'completed' || run.status === 'cancelled')
    );
  }

  /**
   * Retires the correlations' events in the caller's transaction. After commit, pass the returned
   * runs to `interruptRetiredExecutions`, then scrub.
   */
  retireCorrelations(
    tx: Transaction,
    ids: readonly string[],
    eventTypes: readonly WorkflowEvent['type'][]
  ): string[] {
    return this.retirement.retire(tx, ids, eventTypes);
  }

  scrubRetiredCorrelations(tx: Transaction, ids: readonly string[]): void {
    this.retirement.scrub(tx, ids);
  }

  scrubRetiredCorrectionInputs(tx: Transaction, ids: readonly string[]): void {
    this.retirement.scrubCorrectionInputs(tx, ids);
  }

  /** Cooperatively cancels the cancellable runs of `workflow` started for `requestId`. */
  async cancelCorrelatedExecutions(requestId: string, workflow: string): Promise<void> {
    const runs = this.database.read((tx) =>
      this.correlatedExecutions(tx, requestId).filter(
        (run) => run.workflow === workflow && run.canCancel
      )
    );

    for (const run of runs) await this.control.cancel(run.id);
  }

  /** Terminates retired runs and waits for each to stop, so none can write content back. */
  async interruptRetiredExecutions(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      const { accepted } = await this.stopped(() => this.control.terminate(id));

      if (accepted) await this.stopped(() => this.control.result(id));
    }
  }

  /** Runs `work`, treating a run that is gone, already finished or stopped by `work` as stopped. */
  private async stopped<T>(work: () => Promise<T>): Promise<Partial<T>> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof StudyError || error instanceof WorkflowFailedError) return {};

      throw error;
    }
  }
}
