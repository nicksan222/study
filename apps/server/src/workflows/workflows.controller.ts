import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';

import type { AgentProgressInput } from './dto/agent-progress.dto.ts';
import type { CancelExecutionInput, ExecutionIdInput } from './dto/execution-inputs.dto.ts';
import type { ExecutionsInput } from './dto/execution-page.dto.ts';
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
