/** @file Resolves the settings read agentRules. */

import { agentRulesSchema, defaultAgentRules } from '@study/contracts';
import { Effect, Schema } from 'effect';

import type { PreferenceRead } from './preferences.ts';

export function agentRules(preference: PreferenceRead) {
  return () =>
    preference('agent-rules').pipe(
      Effect.map((values) => {
        const resolved = { ...defaultAgentRules, ...values };

        return Schema.is(agentRulesSchema)(resolved) ? resolved : defaultAgentRules;
      })
    );
}
