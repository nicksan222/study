import { agentProgressInputSchema, agentProgressPageSchema } from '../ai/progress.ts';
import { failureSchema } from '../errors.ts';
import { allDependencies, endpointGroup, liveQuery, mutation } from '../protocol.ts';
import {
  executionIdSchema,
  executionSchema,
  executionsInputSchema,
  executionsPageSchema,
  cancelExecutionInputSchema
} from './schemas.ts';

export const workflowsEndpoints = {
  agentProgress: liveQuery(
    'workflows.agentProgress',
    {
      payload: agentProgressInputSchema,
      success: agentProgressPageSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  execution: liveQuery(
    'workflows.execution',
    {
      payload: { id: executionIdSchema },
      success: executionSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  executions: liveQuery(
    'workflows.executions',
    {
      payload: executionsInputSchema,
      success: executionsPageSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  cancelExecution: mutation(
    'workflows.cancelExecution',
    {
      payload: cancelExecutionInputSchema,
      success: executionSchema,
      error: failureSchema
    },
    { changes: ['workflows'] }
  )
};

export const WorkflowsRpc = endpointGroup(workflowsEndpoints);
