import { Inject, Injectable } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import {
  WorkflowClient,
  WorkflowIdConflictError,
  WorkflowNotFoundError,
  WorkflowStateError
} from '@nestjs/workflows';
import type {
  SignalWorkflowOptions,
  StartWorkflowOptions,
  WorkflowCancelResult,
  WorkflowInstance,
  WorkflowInstanceDetails,
  WorkflowJournalEntry,
  WorkflowListFilter,
  WorkflowStartResult,
  WorkflowSignal,
  WorkflowSignalSendResult
} from '@nestjs/workflows';
import { StudyError } from '@study/contracts';
import type { z } from 'zod';

import type { Transaction } from '../database/database.service.ts';
import { revive } from './schema-json.service.ts';
import { WORKFLOW_ENGINE_OPTIONS } from './workflow-engine.module-definition.ts';
import type { WorkflowEngineModuleOptions } from './workflow-engine.module-definition.ts';

/** The input a `@Workflow()` class's `run` accepts. */
declare const startWorkflow: WorkflowClient['start'];

export type WorkflowInputOf<W> = Parameters<typeof startWorkflow<W>>[1];

export type WorkflowStatusDetails = WorkflowInstanceDetails & { journal: WorkflowJournalEntry[] };

/** Engine failures as public error kinds; anything else passes through unchanged. */
function translate(error: unknown): unknown {
  if (error instanceof WorkflowNotFoundError)
    return new StudyError('not_found', error.message, { cause: error });

  if (error instanceof WorkflowStateError || error instanceof WorkflowIdConflictError)
    return new StudyError('invalid_input', error.message, { cause: error });

  return error;
}

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw translate(error);
  }
}

/**
 * Starts and steers durable workflows. Feature services use it instead of the engine client so
 * engine failures surface as `StudyError`s.
 */
@Injectable()
export class WorkflowControlService {
  constructor(
    private readonly client: WorkflowClient,
    @Inject(WORKFLOW_ENGINE_OPTIONS) private readonly options: WorkflowEngineModuleOptions
  ) {}

  /** Whether this process runs the workflow worker; it runs for the whole life of the process. */
  workersRunning(): boolean {
    const worker = this.options.worker;

    return worker !== false && worker?.enabled !== false;
  }

  /**
   * Starts `workflow` once per `id`. With `tx`, the instance commits or rolls back with the
   * caller's transaction; the returned promise settles after the caller's transaction returns.
   */
  start<W>(
    workflow: Type<W>,
    input: WorkflowInputOf<W>,
    options: Omit<StartWorkflowOptions, 'transaction'> & { readonly tx?: Transaction } = {}
  ): Promise<WorkflowStartResult> {
    const { tx, ...rest } = options;

    return guarded(() =>
      this.client.start(workflow, input, tx === undefined ? rest : { ...rest, transaction: tx })
    );
  }

  /** Sends a durable, deduplicated wake-up to workflows waiting on the same key. */
  signal<T>(
    signal: WorkflowSignal<T>,
    payload: NoInfer<T>,
    options: SignalWorkflowOptions
  ): Promise<WorkflowSignalSendResult> {
    return guarded(() => this.client.signal(signal, payload, options));
  }

  /** Requests cooperative cancellation; `accepted` is false once the run has finished. */
  cancel(id: string, reason?: string): Promise<WorkflowCancelResult> {
    return guarded(() => this.client.cancel(id, reason));
  }

  /** Stops a run without compensating, for runs whose correlation was retired. */
  terminate(id: string, reason?: string): Promise<WorkflowCancelResult> {
    return guarded(() => this.client.terminate(id, reason));
  }

  /** Resumes a failed run from its failed steps; completed steps are not repeated. */
  retry(id: string): Promise<WorkflowInstance> {
    return guarded(() => this.client.retry(id));
  }

  /** Settles with the run's output, or rejects with its failure. */
  result<O = unknown>(id: string, signal?: AbortSignal): Promise<O> {
    return guarded(async () => (await this.client.result<O>(id, signal ? { signal } : {})) as O);
  }

  /** The output of a run that stored it JSON-safe, validated with its bigints restored. */
  async resultOf<S extends z.ZodType>(
    id: string,
    schema: S,
    signal?: AbortSignal
  ): Promise<z.infer<S>> {
    const stored = await this.result(id, signal);

    return guarded(async () => schema.parse(revive(schema, stored)));
  }

  /** The run with its journal: every step's status, attempts and last reported progress. */
  async status(id: string): Promise<WorkflowStatusDetails> {
    const details = await guarded(() => this.client.getStatus(id, { journal: true }));

    if (!details) throw new StudyError('not_found', `No workflow run with id ${id}`);

    return details;
  }

  list(filter: WorkflowListFilter = {}): Promise<WorkflowInstance[]> {
    return guarded(() => this.client.list(filter));
  }
}
