/** @file Validates and writes the settings operation saveAgentRules. */

import { agentRulesSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveAgentRules = validatedMutation({
  input: agentRulesSchema,
  message: 'Invalid agent rules',
  write: (tx, input) => {
    tx.store(SettingsStore).saveAgentRules(input);

    return {};
  }
});
