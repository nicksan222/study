/** @file Persists catalog refreshes and retains relevant recommendations. */

import { modelTiers } from '@study/contracts';
import type { LlmSettings, ModelSuggestions, ModelUpdate } from '@study/contracts';
import type { CatalogIdentities } from '@study/server';
import { transaction } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';
import { accountCatalog, ModelUpdatesStore } from '#server/features/settings/store/model-updates';

import { stillSelected } from './model-notices.ts';
import type { CurrentAccount } from './model-reads.ts';
import { resolveLlmSettings, selectedModel } from './models.ts';

function newlySuggested(
  settings: LlmSettings,
  previous: Readonly<Record<string, readonly string[]>>,
  suggestions: ModelSuggestions
) {
  return modelTiers.flatMap((tier) => {
    const { provider, modelId } = selectedModel(settings, tier);
    const known = previous[String(provider)];
    const model = suggestions[String(provider)]?.[tier];

    return known?.length && model && modelId && !known.includes(model) && model !== modelId
      ? [{ tier, provider, model, previousModel: modelId }]
      : [];
  });
}

function retainSelectedIdentities(
  settings: LlmSettings,
  previous: CatalogIdentities,
  incoming: CatalogIdentities
) {
  const merged = { ...previous, ...incoming };

  for (const tier of modelTiers) {
    const { provider, modelId } = selectedModel(settings, tier);
    const key = String(provider);
    const current = merged[key];

    if (!modelId || !current || current.some(({ id }) => id === modelId)) continue;

    const saved = previous[key]?.find(({ id }) => id === modelId);

    if (saved) merged[key] = [...current, saved];
  }

  return merged;
}

export function refreshModelCatalog(account: CurrentAccount) {
  return (
    catalog: Readonly<Record<string, readonly string[]>>,
    recommendations: readonly ModelUpdate[],
    suggestions?: ModelSuggestions,
    identities?: CatalogIdentities,
    chatAccount = account()
  ) =>
    transaction((tx) => {
      const records = tx.store(ModelUpdatesStore);
      const stored = records.snapshot(undefined);
      const previous = accountCatalog(stored, chatAccount);
      const settings = resolveLlmSettings(tx.store(SettingsStore).preference('llm'));
      const candidates = [
        ...recommendations,
        ...newlySuggested(settings, previous.catalog, suggestions ?? {}).filter(
          (entry) => !recommendations.some(({ tier }) => tier === entry.tier)
        )
      ];
      const discovered = Object.fromEntries(
        Object.entries(catalog).filter(
          ([provider, ids]) => ids.length || provider in previous.catalog
        )
      );
      const next = {
        catalog: { ...previous.catalog, ...discovered },
        ...(chatAccount === undefined ? {} : { chatAccount }),
        recommendations: [
          ...previous.recommendations.filter(
            (entry) =>
              stillSelected(settings, entry) &&
              !candidates.some(({ tier }) => tier === entry.tier) &&
              (catalog[String(entry.provider)]?.includes(entry.model) ?? true)
          ),
          ...candidates
        ],
        dismissed: previous.dismissed,
        ...(identities
          ? {
              identities: retainSelectedIdentities(settings, previous.identities ?? {}, identities)
            }
          : previous.identities
            ? { identities: previous.identities }
            : {}),
        ...(suggestions || previous.suggestions
          ? { suggestions: { ...previous.suggestions, ...suggestions } }
          : {})
      };

      if (JSON.stringify(stored) !== JSON.stringify(next)) records.save(next);
    });
}
