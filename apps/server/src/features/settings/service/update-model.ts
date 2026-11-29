/** @file Accepts or dismisses a currently applicable model recommendation. */

import { StudyError } from '@study/contracts';
import type { ModelUpdate } from '@study/contracts';
import { transaction } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';
import { accountCatalog, ModelUpdatesStore } from '#server/features/settings/store/model-updates';

import { sameNotice, stillSelected } from './model-notices.ts';
import type { CurrentAccount } from './model-reads.ts';
import { resolveLlmSettings, selectedModel } from './models.ts';

export function updateModel(account: CurrentAccount) {
  return (notice: ModelUpdate, apply: boolean) =>
    transaction((tx) => {
      const models = tx.store(ModelUpdatesStore);
      const stored = models.snapshot(undefined);
      const snapshot = accountCatalog(stored, account());
      const preferences = tx.store(SettingsStore);
      const settings = resolveLlmSettings(preferences.preference('llm'));
      const current = selectedModel(settings, notice.tier);

      if (apply && current.provider === notice.provider && current.modelId === notice.model)
        return {};

      if (
        !snapshot.recommendations.some((entry) => sameNotice(entry, notice)) ||
        !stillSelected(settings, notice) ||
        snapshot.dismissed.some((entry) => sameNotice(entry, notice)) ||
        !snapshot.catalog[String(notice.provider)]?.includes(notice.model)
      ) {
        if (apply) throw new StudyError('invalid_input', 'Model recommendation has changed');

        return {};
      }

      if (apply) {
        preferences.saveLlmSettings({
          ...settings,
          [notice.tier]: { provider: notice.provider, model: notice.model }
        });
      } else {
        models.save({
          ...stored,
          dismissed: [...stored.dismissed, notice]
        });
      }

      return {};
    });
}
