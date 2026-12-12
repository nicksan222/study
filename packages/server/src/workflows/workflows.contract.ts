import { allDependencies, mutation, query } from '../api/protocol.ts';
import { agentProgressInputSchema, agentProgressPageSchema } from './dto/agent-progress.dto.ts';
import { cancelExecutionInputSchema, executionIdInputSchema } from './dto/execution-inputs.dto.ts';
import { executionsInputSchema, executionsPageSchema } from './dto/execution-page.dto.ts';
import { executionSchema } from './entities/execution.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

export const workflowsContract = {
  agentProgress: query(agentProgressInputSchema, agentProgressPageSchema, reads),
  execution: query(executionIdInputSchema, executionSchema, reads),
  executions: query(executionsInputSchema, executionsPageSchema, reads),
  cancelExecution: mutation(cancelExecutionInputSchema, executionSchema, {
    changes: ['workflows']
  })
};
