/** @file Reads the current account’s undismissed model recommendations. */

import { Effect } from 'effect';

import { accountCatalog } from '#server/features/settings/store/model-updates';

import { sameNotice, stillSelected } from './model-notices.ts';
import type { CurrentAccount, ModelSnapshotRead } from './model-reads.ts';
import { resolveLlmSettings } from './models.ts';
import type { PreferenceRead } from './preferences.ts';

export function modelUpdates(
  snapshot: ModelSnapshotRead,
  preference: PreferenceRead,
  account: CurrentAccount,
  showNotices: boolean
) {
  return Effect.fnUntraced(function* () {
    if (!showNotices) return [];

    const { recommendations, dismissed } = accountCatalog(yield* snapshot(undefined), account());
    const settings = resolveLlmSettings(yield* preference('llm'));

    return recommendations.filter(
      (notice) =>
        stillSelected(settings, notice) && !dismissed.some((entry) => sameNotice(entry, notice))
    );
  });
}
