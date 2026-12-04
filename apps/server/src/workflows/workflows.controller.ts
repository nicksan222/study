import type {
  AgentProgressInput,
  CancelExecutionInput,
  ExecutionIdInput,
  ExecutionsInput
} from '@study/contracts';

import { Contract } from '../core/rpc/contract.decorator.ts';
import type { ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { WorkflowsService } from './workflows.service.ts';

@Contract('workflows')
export class WorkflowsController implements ContractImplementation<'workflows'> {
  constructor(private readonly workflows: WorkflowsService) {}

  agentProgress(input: AgentProgressInput) {
    return this.workflows.agentProgress(input);
  }

  execution({ id }: ExecutionIdInput) {
    return this.workflows.execution(id);
  }

  executions(input: ExecutionsInput) {
    return this.workflows.executions(input);
  }

  cancelExecution(input: CancelExecutionInput) {
    return this.workflows.cancelExecution(input);
  }
}
