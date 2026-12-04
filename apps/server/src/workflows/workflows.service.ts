import { Injectable } from '@nestjs/common';
import type {
  AgentProgress,
  AgentProgressInput,
  CancelExecutionInput,
  Execution,
  ExecutionId,
  ExecutionsInput,
  ExecutionsPage,
  WorkflowEvent
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

@Injectable()
export class WorkflowsService {
  agentProgress(input: AgentProgressInput): AgentProgress[] {
    throw new Error('Not implemented');
  }

  execution(id: ExecutionId): Execution {
    throw new Error('Not implemented');
  }

  executions(input: ExecutionsInput): ExecutionsPage {
    throw new Error('Not implemented');
  }

  cancelExecution(input: CancelExecutionInput): Promise<Execution> {
    throw new Error('Not implemented');
  }

  executionInTransaction(tx: Transaction, id: ExecutionId): Execution {
    throw new Error('Not implemented');
  }

  correlatedExecutions(tx: Transaction, correlationId: string, eventId?: string): Execution[] {
    throw new Error('Not implemented');
  }

  attemptTerminal(tx: Transaction, operationId: string, attempt: number): boolean {
    throw new Error('Not implemented');
  }

  retireCorrelations(
    tx: Transaction,
    ids: readonly string[],
    eventTypes: readonly WorkflowEvent['type'][]
  ): string[] {
    throw new Error('Not implemented');
  }

  scrubRetiredCorrelations(tx: Transaction, ids: readonly string[]): void {
    throw new Error('Not implemented');
  }

  scrubRetiredCorrectionInputs(tx: Transaction, ids: readonly string[]): void {
    throw new Error('Not implemented');
  }

  cancelCorrelatedExecutions(requestId: string, workflow: string): Promise<void> {
    throw new Error('Not implemented');
  }

  interruptRetiredExecutions(ids: readonly string[]): Promise<void> {
    throw new Error('Not implemented');
  }
}
