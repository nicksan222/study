/** @file Lists the models and recommendations for the current account. */

import { Effect } from 'effect';

import { accountCatalog } from '#server/features/settings/store/model-updates';

import { stillSelected } from './model-notices.ts';
import type { CurrentAccount, ModelSnapshotRead } from './model-reads.ts';
import { resolveLlmSettings } from './models.ts';
import type { PreferenceRead } from './preferences.ts';

export function modelCatalog(
  snapshot: ModelSnapshotRead,
  preference: PreferenceRead,
  account: CurrentAccount
) {
  return Effect.fnUntraced(function* () {
    const { catalog, recommendations, suggestions } = accountCatalog(
      yield* snapshot(undefined),
      account()
    );
    const settings = resolveLlmSettings(yield* preference('llm'));

    return {
      models: catalog,
      suggestions: suggestions ?? {},
      recommendations: recommendations.filter((notice) => stillSelected(settings, notice))
    };
  });
}
