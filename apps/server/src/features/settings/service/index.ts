/** @file Registers settings operations and acquires their shared resources. */

import {
  ChatGptSession,
  defineService,
  ModelUpdateNotices,
  useStore,
  UsageStore
} from '@study/server';
import { Effect, Option } from 'effect';

import { SettingsStore } from '#server/features/settings/store/index';
import { ModelUpdatesStore } from '#server/features/settings/store/model-updates';

import { agentRules } from './agent-rules.ts';
import { appSettings } from './app-settings.ts';
import { appearancePreferences } from './appearance-preferences.ts';
import { catalogIdentities } from './catalog-identities.ts';
import { concurrencySettings } from './concurrency-settings.ts';
import { boundLanguage } from './language.ts';
import { llmSettings } from './llm-settings.ts';
import { materialSettings } from './material-settings.ts';
import { modelCatalog } from './model-catalog.ts';
import { modelUpdates } from './model-updates.ts';
import { model } from './model.ts';
import { quizSettings } from './quiz-settings.ts';
import { refreshModelCatalog } from './refresh-model-catalog.ts';
import { makeModelRecommendationRefresh } from './refresh-model-recommendations.ts';
import { reviewSettings } from './review-settings.ts';
import { saveAgentRules } from './save-agent-rules.ts';
import { saveAppSettings } from './save-app-settings.ts';
import { saveAppearancePreferences } from './save-appearance-preferences.ts';
import { saveConcurrencySettings } from './save-concurrency-settings.ts';
import { saveLlmSettings } from './save-llm-settings.ts';
import { saveMaterialSettings } from './save-material-settings.ts';
import { saveModelTier } from './save-model-tier.ts';
import { saveQuizSettings } from './save-quiz-settings.ts';
import { saveReviewSettings } from './save-review-settings.ts';
import { saveVoiceSettings } from './save-voice-settings.ts';
import { saveWorkspacePreferences } from './save-workspace-preferences.ts';
import { updateModel } from './update-model.ts';
import { voiceSettings } from './voice-settings.ts';
import { workspacePreferences } from './workspace-preferences.ts';

export const Settings = defineService('study/Settings', function* () {
  const usage = yield* useStore(UsageStore);
  const session = Option.getOrUndefined(yield* Effect.serviceOption(ChatGptSession));
  const account = () => session?.manager.catalogAccount();
  const { preference } = yield* useStore(SettingsStore);
  const catalog = yield* useStore(ModelUpdatesStore);
  const showNotices = yield* ModelUpdateNotices;
  const readLlm = llmSettings(preference);
  const refresh = refreshModelCatalog(account);
  const refreshModelRecommendations = yield* makeModelRecommendationRefresh(
    readLlm,
    catalogIdentities(catalog.snapshot),
    refresh
  );

  return {
    usage: usage.usageReport,
    llmSettings: readLlm,
    saveLlmSettings: saveLlmSettings(account),
    saveModelTier: saveModelTier(account),
    model: model(preference),
    modelCatalog: modelCatalog(catalog.snapshot, preference, account),
    modelUpdates: modelUpdates(catalog.snapshot, preference, account, showNotices),
    refreshModelCatalog: refresh,
    updateModel: updateModel(account),
    refreshModelRecommendations,
    language: boundLanguage(preference),
    workspacePreferences,
    voiceSettings: voiceSettings(preference),
    saveVoiceSettings,
    agentRules: agentRules(preference),
    saveAgentRules,
    quizSettings: quizSettings(preference),
    saveQuizSettings,
    saveWorkspacePreferences,
    concurrencySettings: concurrencySettings(preference),
    saveConcurrencySettings,
    appearancePreferences: appearancePreferences(preference),
    saveAppearancePreferences,
    appSettings: appSettings(preference),
    materialSettings: materialSettings(preference),
    reviewSettings: reviewSettings(preference),
    saveAppSettings,
    saveMaterialSettings,
    saveReviewSettings
  };
});
