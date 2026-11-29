/** @file Validates and saves the user's selection for all model tiers. */

import { llmSettingsSchema, modelTiers } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';
import { accountCatalog, ModelUpdatesStore } from '#server/features/settings/store/model-updates';

import type { CurrentAccount } from './model-reads.ts';
import { resolveLlmSettings, validateChoice, withoutAstra } from './models.ts';

export function saveLlmSettings(account: CurrentAccount) {
  return validatedMutation({
    input: llmSettingsSchema,
    message: 'Invalid settings',
    write: (tx, input) => {
      const catalog = accountCatalog(
        tx.store(ModelUpdatesStore).snapshot(undefined),
        account()
      ).catalog;
      const saved = resolveLlmSettings(tx.store(SettingsStore).preference('llm'));

      for (const tier of modelTiers) validateChoice(input[tier], saved[tier], catalog);

      tx.store(SettingsStore).saveLlmSettings({
        tiny: withoutAstra(input.tiny),
        medium: withoutAstra(input.medium),
        smart: withoutAstra(input.smart)
      });

      return {};
    }
  });
}
