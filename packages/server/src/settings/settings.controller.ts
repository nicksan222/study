import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';

import type { UsageQuery } from './dto/query-usage.dto.ts';
import type { AppearancePreferencesPatch } from './dto/save-appearance-preferences.dto.ts';
import type { SaveModelTierInput } from './dto/save-model-tier.dto.ts';
import type {
  ConnectTurso,
  SaveStorageSettings,
  UploadToTurso
} from './dto/save-storage-settings.dto.ts';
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
import { TursoSyncService } from './turso-sync.service.ts';

@Contract('settings')
export class SettingsController implements ContractImplementation<'settings'> {
  constructor(
    private readonly settings: SettingsService,
    private readonly models: ModelSettingsService,
    private readonly turso: TursoSyncService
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

  storageSettings() {
    return this.settings.storageSettings();
  }

  saveStorageSettings(input: SaveStorageSettings) {
    return this.settings.saveStorageSettings(input);
  }

  connectTurso(input: ConnectTurso) {
    return this.settings.connectTurso(input);
  }

  uploadToTurso(input: UploadToTurso) {
    return this.turso.upload(input);
  }

  tursoSync() {
    return this.turso.sync();
  }

  downloadFromTurso() {
    return this.turso.download();
  }
}
