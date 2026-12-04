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
import { SettingsService } from './settings.service.ts';

@Contract('settings')
export class SettingsController implements ContractImplementation<'settings'> {
  constructor(private readonly settings: SettingsService) {}

  voiceSettings() {
    return this.settings.voiceSettings();
  }

  saveVoiceSettings(input: VoiceSettingsPatch) {
    return this.settings.saveVoiceSettings(input);
  }

  saveModelTier(input: SaveModelTierInput) {
    return this.settings.saveModelTier(input);
  }

  modelUpdates() {
    return this.settings.modelUpdates();
  }

  modelCatalog() {
    return this.settings.modelCatalog();
  }

  refreshModelCatalog() {
    return this.settings.refreshModelCatalog();
  }

  applyModelUpdate(input: ModelUpdate) {
    return this.settings.applyModelUpdate(input);
  }

  dismissModelUpdate(input: ModelUpdate) {
    return this.settings.dismissModelUpdate(input);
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
    return this.settings.llmSettings();
  }

  reviewSettings() {
    return this.settings.reviewSettings();
  }

  saveAppSettings(input: AppSettings) {
    return this.settings.saveAppSettings(input);
  }

  saveLlmSettings(input: LlmSettings) {
    return this.settings.saveLlmSettings(input);
  }

  saveReviewSettings(input: ReviewSettings) {
    return this.settings.saveReviewSettings(input);
  }
}
