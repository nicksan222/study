/** @file Composes workflows application operations behind the feature boundary. */

import { defineService } from '@study/server';

import { makeWorkflows } from './executions.ts';

export const Workflows = defineService('study/Workflows', makeWorkflows);
