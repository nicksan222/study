/** @file Workflow execution and agent progress reads under the `workflows` live-query scope. */

import { defineStore } from '@study/server';

import { makeAgentProgressRows } from './agent-progress.ts';
import { makeExecutionRows } from './executions.ts';

export const WorkflowsStore = defineStore('workflows', makeExecutionRows, makeAgentProgressRows);
