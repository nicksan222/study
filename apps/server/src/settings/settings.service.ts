import { Injectable } from '@nestjs/common';
import type {
  AgentRules,
  AppearancePreferences,
  AppearancePreferencesPatch,
  AppSettings,
  ConcurrencySettings,
  LlmProvider,
  LlmSettings,
  MaterialSettings,
  ModelCatalogRefresh,
  ModelCatalogView,
  ModelSelection,
  ModelTier,
  ModelUpdate,
  QuizSettings,
  ReviewSettings,
  SaveModelTierInput,
  UsageQuery,
  UsageReport,
  VoiceSettings,
  VoiceSettingsPatch,
  WorkspacePreferences
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

export type Saved = Record<string, never>;

export type AppLanguage = 'english' | 'italian';

@Injectable()
export class SettingsService {
  voiceSettings(): VoiceSettings {
    throw new Error('Not implemented');
  }

  saveVoiceSettings(input: VoiceSettingsPatch): Saved {
    throw new Error('Not implemented');
  }

  saveModelTier(input: SaveModelTierInput): Saved {
    throw new Error('Not implemented');
  }

  modelUpdates(): ModelUpdate[] {
    throw new Error('Not implemented');
  }

  modelCatalog(): ModelCatalogView {
    throw new Error('Not implemented');
  }

  refreshModelCatalog(): Promise<ModelCatalogRefresh> {
    throw new Error('Not implemented');
  }

  applyModelUpdate(input: ModelUpdate): Saved {
    throw new Error('Not implemented');
  }

  dismissModelUpdate(input: ModelUpdate): Saved {
    throw new Error('Not implemented');
  }

  usage(input: UsageQuery): UsageReport {
    throw new Error('Not implemented');
  }

  agentRules(): AgentRules {
    throw new Error('Not implemented');
  }

  saveAgentRules(input: AgentRules): Saved {
    throw new Error('Not implemented');
  }

  quizSettings(): QuizSettings {
    throw new Error('Not implemented');
  }

  saveQuizSettings(input: QuizSettings): Saved {
    throw new Error('Not implemented');
  }

  workspacePreferences(): WorkspacePreferences {
    throw new Error('Not implemented');
  }

  saveWorkspacePreferences(input: WorkspacePreferences): Saved {
    throw new Error('Not implemented');
  }

  concurrencySettings(): ConcurrencySettings {
    throw new Error('Not implemented');
  }

  saveConcurrencySettings(input: ConcurrencySettings): Promise<Saved> {
    throw new Error('Not implemented');
  }

  appearancePreferences(): AppearancePreferences {
    throw new Error('Not implemented');
  }

  saveAppearancePreferences(input: AppearancePreferencesPatch): Saved {
    throw new Error('Not implemented');
  }

  appSettings(): AppSettings {
    throw new Error('Not implemented');
  }

  llmSettings(): LlmSettings {
    throw new Error('Not implemented');
  }

  reviewSettings(): ReviewSettings {
    throw new Error('Not implemented');
  }

  saveAppSettings(input: AppSettings): Saved {
    throw new Error('Not implemented');
  }

  saveLlmSettings(input: LlmSettings): Saved {
    throw new Error('Not implemented');
  }

  saveReviewSettings(input: ReviewSettings): Saved {
    throw new Error('Not implemented');
  }

  materialSettings(): MaterialSettings {
    throw new Error('Not implemented');
  }

  saveMaterialSettings(input: MaterialSettings): Saved {
    throw new Error('Not implemented');
  }

  language(): AppLanguage {
    throw new Error('Not implemented');
  }

  model(tier: ModelTier, requiredProvider?: LlmProvider): ModelSelection {
    throw new Error('Not implemented');
  }

  appLanguage(tx: Transaction): AppLanguage {
    throw new Error('Not implemented');
  }

  quizSettingsInTransaction(tx: Transaction): QuizSettings {
    throw new Error('Not implemented');
  }

  reviewSettingsInTransaction(tx: Transaction): ReviewSettings {
    throw new Error('Not implemented');
  }

  workspacePreferencesInTransaction(tx: Transaction): WorkspacePreferences {
    throw new Error('Not implemented');
  }
}
