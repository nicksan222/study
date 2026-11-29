/** @file Validates and saves the user's selection for one model tier. */

import { saveModelTierSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';
import { accountCatalog, ModelUpdatesStore } from '#server/features/settings/store/model-updates';

import type { CurrentAccount } from './model-reads.ts';
import { resolveLlmSettings, validateChoice, withoutAstra } from './models.ts';

export function saveModelTier(account: CurrentAccount) {
  return validatedMutation({
    input: saveModelTierSchema,
    message: 'Invalid model selection',
    write: (tx, { tier, setup }) => {
      const store = tx.store(SettingsStore);
      const saved = resolveLlmSettings(store.preference('llm'));
      const catalog = accountCatalog(
        tx.store(ModelUpdatesStore).snapshot(undefined),
        account()
      ).catalog;

      validateChoice(setup, saved[tier], catalog);
      store.saveLlmSettings({ ...saved, [tier]: withoutAstra(setup) });

      return {};
    }
  });
}
