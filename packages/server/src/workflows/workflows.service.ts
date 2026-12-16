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

  agentProgress(input: AgentProgressInput): Promise<AgentProgress[]> {
    return this.progress.snapshot(input);
  }

  execution(id: ExecutionId): Promise<Execution> {
    return this.database.read((tx) => this.repository.execution(tx, id));
  }

  async executions(input: ExecutionsInput): Promise<ExecutionsPage> {
    return this.database.read(async (tx) => {
      const items = await this.repository.executions(tx, { ...input, limit: input.limit + 1 });

      if (items.length <= input.limit) return { items, next: null };

      items.pop();
      const last = items.at(-1)!;

      return { items, next: { id: last.id, createdAtMs: last.createdAtMs } };
    });
  }

  /** `safe` cancels cooperatively and compensates; `unsafe` stops the run where it is. */
  async cancelExecution({ id, mode }: CancelExecutionInput): Promise<Execution> {
    const execution = await this.execution(id);

    if (!execution.canCancel) throw featureErrors.invalidInput();

    await (mode === 'safe' ? this.control.cancel(id) : this.control.terminate(id));

    return this.execution(id);
  }

  executionInTransaction(tx: Transaction, id: ExecutionId): Promise<Execution> {
    return this.repository.execution(tx, id);
  }

  /** Every run started for a correlation, or for one of its events, newest first. */
  async correlatedExecutions(
    tx: Transaction,
    correlationId: string,
    eventId?: string
  ): Promise<Execution[]> {
    const rows: Execution[] = [];

    let before: ExecutionsInput['before'];

    for (;;) {
      const page = await this.repository.executions(tx, {
        correlationId,
        eventId,
        before,
        limit: correlationPage
      });
      const last = page[correlationPage - 1];

      rows.push(...page);

      if (!last) return rows;

      before = { id: last.id, createdAtMs: last.createdAtMs };
    }
  }

  /**
   * Retires the correlations' events in the caller's transaction. After commit, pass the returned
   * runs to `interruptRetiredExecutions`, then scrub.
   */
  retireCorrelations(
    tx: Transaction,
    ids: readonly string[],
    eventTypes: readonly WorkflowEvent['type'][]
  ): Promise<string[]> {
    return this.retirement.retire(tx, ids, eventTypes);
  }

  async scrubRetiredCorrelations(tx: Transaction, ids: readonly string[]): Promise<void> {
    await this.retirement.scrub(tx, ids);
  }

  /** Cooperatively cancels the cancellable runs of `workflow` started for `requestId`. */
  async cancelCorrelatedExecutions(requestId: string, workflow: string): Promise<void> {
    const runs = await this.database.read(async (tx) =>
      (await this.correlatedExecutions(tx, requestId)).filter(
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
