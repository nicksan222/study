/** @file Composes workflows application operations behind the feature boundary. */

import { databaseChanges, defineService, useStore, WorkflowControl } from '@study/server';

import { AgentProgressStore } from '#server/features/workflows/store/agent-progress';
import { ExecutionStore } from '#server/features/workflows/store/index';

import { makeAgentProgress } from './agent-progress.ts';
import { makeCancelExecution } from './cancel-execution.ts';
import { executionUpdates } from './execution-updates.ts';
import { makeExecutions } from './executions.ts';
import { makeSubscribeAgentProgress } from './subscribe-agent-progress.ts';
import { makeSubscribeExecutions } from './subscribe-executions.ts';

export const Workflows = defineService('study/Workflows', function* () {
  const changes = yield* databaseChanges;
  const control = yield* WorkflowControl;
  const store = yield* useStore(ExecutionStore);
  const progressStore = yield* useStore(AgentProgressStore);
  const updates = executionUpdates(changes);
  const agentProgress = makeAgentProgress(progressStore);
  const executions = makeExecutions(store);

  return {
    agentProgress,
    subscribeAgentProgress: makeSubscribeAgentProgress(updates, agentProgress),
    execution: store.execution,
    findExecution: store.findExecution,
    executions,
    subscribeExecutions: makeSubscribeExecutions(updates, executions),
    cancelExecution: makeCancelExecution(control, store)
  };
});
