/** @file Binds workflow execution lookup, listing, subscription, and cancellation RPCs to the workflow service. */

import { WorkflowsRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Workflows } from '#server/features/workflows/service/index';

export const WorkflowsRpcLive = defineRpc(
  WorkflowsRpc,
  { workflows: Workflows },
  ({ workflows }) => ({
    'workflows.execution': ({ id }) => workflows.execution(id),
    'workflows.findExecution': ({ id }) => workflows.findExecution(id)
  })
);
