import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

import type { AgentProgressInput } from './dto/agent-progress.dto.ts';
import type { CancelExecutionInput, ExecutionIdInput } from './dto/execution-inputs.dto.ts';
import type { ExecutionsInput } from './dto/execution-page.dto.ts';
import { WorkflowsService } from './workflows.service.ts';

@Contract('workflows')
export class WorkflowsController implements ContractImplementation<'workflows'> {
  constructor(private readonly workflows: WorkflowsService) {}

  agentProgress(@Input() input: AgentProgressInput) {
    return this.workflows.agentProgress(input);
  }

  execution(@Input() { id }: ExecutionIdInput) {
    return this.workflows.execution(id);
  }

  executions(@Input() input: ExecutionsInput) {
    return this.workflows.executions(input);
  }

  cancelExecution(@Input() input: CancelExecutionInput) {
    return this.workflows.cancelExecution(input);
  }
}
