/** @file Composes settings application operations behind the feature boundary. */

import {
  ChatGptSession,
  defineService,
  ModelUpdateNotices,
  optional,
  UsageStore,
  storeOperation
} from '@study/server';
import { Semaphore } from 'effect';

import { makeModelCatalogRefresh } from './model-catalog.ts';
import { modelUpdateOperations } from './model-updates.ts';
import { settingsModelOperations } from './models.ts';
import {
  appLanguage,
  quizSettingsInTransaction,
  reviewSettingsInTransaction,
  settingsPreferenceOperations,
  workspacePreferencesInTransaction
} from './preferences.ts';

const make = function* () {
  const session = yield* optional(ChatGptSession);
  const account = () => session?.manager.catalogAccount();
  const models = settingsModelOperations(account);
  const { catalogIdentities, ...updates } = modelUpdateOperations(
    account,
    yield* ModelUpdateNotices
  );
  const refresh = yield* makeModelCatalogRefresh(
    models.llmSettings,
    catalogIdentities,
    updates.refreshModelCatalog
  );
  const catalogLock = Semaphore.makeUnsafe(1);

  return {
    usage: storeOperation(UsageStore, 'usageReport'),
    ...models,
    ...updates,
    refreshModelRecommendations: (session: Parameters<typeof refresh>[0]) =>
      catalogLock.withPermit(refresh(session)),
    ...settingsPreferenceOperations()
  };
};

export const Settings = defineService('study/Settings', make, {
  appLanguage,
  quizSettingsInTransaction,
  reviewSettingsInTransaction,
  workspacePreferencesInTransaction
});
