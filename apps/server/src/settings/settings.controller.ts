import type {
  AgentRules,
  AppearancePreferencesPatch,
  AppSettings,
  ConcurrencySettings,
  LlmSettings,
  ModelUpdate,
  QuizSettings,
  ReviewSettings,
  SaveModelTierInput,
  UsageQuery,
  VoiceSettingsPatch,
  WorkspacePreferences
} from '@study/contracts';

import { Contract } from '../core/rpc/contract.decorator.ts';
import type { ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import { SettingsService } from './settings.service.ts';

@Contract('settings')
export class SettingsController implements ContractImplementation<'settings'> {
  constructor(
    private readonly settings: SettingsService,
    private readonly models: ModelSettingsService
  ) {}

  voiceSettings() {
    return this.settings.voiceSettings();
  }

  saveVoiceSettings(input: VoiceSettingsPatch) {
    return this.settings.saveVoiceSettings(input);
  }

  saveModelTier(input: SaveModelTierInput) {
    return this.models.saveModelTier(input);
  }

  modelUpdates() {
    return this.models.modelUpdates();
  }

  modelCatalog() {
    return this.models.modelCatalog();
  }

  refreshModelCatalog() {
    return this.models.refreshModelCatalog();
  }

  applyModelUpdate(input: ModelUpdate) {
    return this.models.applyModelUpdate(input);
  }

  dismissModelUpdate(input: ModelUpdate) {
    return this.models.dismissModelUpdate(input);
  }

  usage(input: UsageQuery) {
    return this.settings.usage(input);
  }

  agentRules() {
    return this.settings.agentRules();
  }

  saveAgentRules(input: AgentRules) {
    return this.settings.saveAgentRules(input);
  }

  quizSettings() {
    return this.settings.quizSettings();
  }

  saveQuizSettings(input: QuizSettings) {
    return this.settings.saveQuizSettings(input);
  }

  workspacePreferences() {
    return this.settings.workspacePreferences();
  }

  saveWorkspacePreferences(input: WorkspacePreferences) {
    return this.settings.saveWorkspacePreferences(input);
  }

  concurrencySettings() {
    return this.settings.concurrencySettings();
  }

  saveConcurrencySettings(input: ConcurrencySettings) {
    return this.settings.saveConcurrencySettings(input);
  }

  appearancePreferences() {
    return this.settings.appearancePreferences();
  }

  saveAppearancePreferences(input: AppearancePreferencesPatch) {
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

  saveAppSettings(input: AppSettings) {
    return this.settings.saveAppSettings(input);
  }

  saveLlmSettings(input: LlmSettings) {
    return this.models.saveLlmSettings(input);
  }

  saveReviewSettings(input: ReviewSettings) {
    return this.settings.saveReviewSettings(input);
  }
}
