/** @file The neutral English, source-free environment that tool and agent tests run against. */

import { defaultAgentRules } from '@study/contracts';
import { agentsLayer } from '@study/server';
import type { AgentsConfig } from '@study/server';
import { Effect } from 'effect';

export const toolEnvironment = {
  language: 'en',
  searchSources: () => Effect.succeed([])
} satisfies Pick<AgentsConfig, 'language' | 'searchSources'>;

/** Agents over `model` with the tool environment and default rules unless `config` overrides them. */
export const neutralAgents = (config: Pick<AgentsConfig, 'model'> & Partial<AgentsConfig>) =>
  agentsLayer({ ...toolEnvironment, rules: Effect.succeed(defaultAgentRules), ...config });
