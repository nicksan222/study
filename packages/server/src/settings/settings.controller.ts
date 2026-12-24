import { Contract, Input } from '#core/rpc';
import type { ContractImplementation } from '#core/rpc';

import { AvailableModelsService } from './available-models.service.ts';
import type { AvailableModelsQuery } from './dto/query-available-models.dto.ts';
import type { UsageQuery } from './dto/query-usage.dto.ts';
import type { AppearancePreferencesPatch } from './dto/save-appearance-preferences.dto.ts';
import type { SaveModelTierInput } from './dto/save-model-tier.dto.ts';
import type { VoiceSettingsPatch } from './dto/save-voice-settings.dto.ts';
import type { AgentRules } from './entities/agent-rules.entity.ts';
import type { AppSettings } from './entities/app-settings.entity.ts';
import type { ConcurrencySettings } from './entities/concurrency-settings.entity.ts';
import type { LlmSettings } from './entities/llm-settings.entity.ts';
import type { ModelUpdate } from './entities/model-update.entity.ts';
import type { QuizSettings } from './entities/quiz-settings.entity.ts';
import type { ReviewSettings } from './entities/review-settings.entity.ts';
import type { WorkspacePreferences } from './entities/workspace-preferences.entity.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import { SettingsService } from './settings.service.ts';

@Contract('settings')
export class SettingsController implements ContractImplementation<'settings'> {
  constructor(
    private readonly settings: SettingsService,
    private readonly models: ModelSettingsService,
    private readonly available: AvailableModelsService
  ) {}

  voiceSettings() {
    return this.settings.voiceSettings();
  }

  saveVoiceSettings(@Input() input: VoiceSettingsPatch) {
    return this.settings.saveVoiceSettings(input);
  }

  saveModelTier(@Input() input: SaveModelTierInput) {
    return this.models.saveModelTier(input);
  }

  modelUpdates() {
    return this.models.modelUpdates();
  }

  modelCatalog() {
    return this.models.modelCatalog();
  }

  availableModels(@Input() input: AvailableModelsQuery) {
    return this.available.availableModels(input);
  }

  refreshModelCatalog() {
    return this.models.refreshModelCatalog();
  }

  applyModelUpdate(@Input() input: ModelUpdate) {
    return this.models.applyModelUpdate(input);
  }

  dismissModelUpdate(@Input() input: ModelUpdate) {
    return this.models.dismissModelUpdate(input);
  }

  usage(@Input() input: UsageQuery) {
    return this.settings.usage(input);
  }

  agentRules() {
    return this.settings.agentRules();
  }

  saveAgentRules(@Input() input: AgentRules) {
    return this.settings.saveAgentRules(input);
  }

  quizSettings() {
    return this.settings.quizSettings();
  }

  saveQuizSettings(@Input() input: QuizSettings) {
    return this.settings.saveQuizSettings(input);
  }

  workspacePreferences() {
    return this.settings.workspacePreferences();
  }

  saveWorkspacePreferences(@Input() input: WorkspacePreferences) {
    return this.settings.saveWorkspacePreferences(input);
  }

  concurrencySettings() {
    return this.settings.concurrencySettings();
  }

  saveConcurrencySettings(@Input() input: ConcurrencySettings) {
    return this.settings.saveConcurrencySettings(input);
  }

  appearancePreferences() {
    return this.settings.appearancePreferences();
  }

  saveAppearancePreferences(@Input() input: AppearancePreferencesPatch) {
    return this.settings.saveAppearancePreferences(input);
  }

  appSettings() {
    return this.settings.appSettings();
  }

  llmSettings() {
    return this.models.llmSettings();
  }

  reviewSettings() {
    return this.settings.reviewSettings();
  }

  saveAppSettings(@Input() input: AppSettings) {
    return this.settings.saveAppSettings(input);
  }

  saveLlmSettings(@Input() input: LlmSettings) {
    return this.models.saveLlmSettings(input);
  }

  saveReviewSettings(@Input() input: ReviewSettings) {
    return this.settings.saveReviewSettings(input);
  }
}
