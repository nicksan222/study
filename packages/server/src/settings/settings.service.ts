import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { z } from 'zod';

import { AdmissionService } from '#core/ai';
import type { AiPreferences } from '#core/ai';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { UsageService } from '#core/observability/usage.service';

import type { UsageQuery } from './dto/query-usage.dto.ts';
import { appearancePreferencesPatchSchema } from './dto/save-appearance-preferences.dto.ts';
import type { AppearancePreferencesPatch } from './dto/save-appearance-preferences.dto.ts';
import { voiceSettingsPatchSchema } from './dto/save-voice-settings.dto.ts';
import type { VoiceSettingsPatch } from './dto/save-voice-settings.dto.ts';
import { agentRulesSchema, defaultAgentRules } from './entities/agent-rules.entity.ts';
import type { AgentRuleKey, AgentRules } from './entities/agent-rules.entity.ts';
import {
  Appearance,
  appSettingsSchema,
  Language,
  usernameSchema
} from './entities/app-settings.entity.ts';
import type { AppSettings } from './entities/app-settings.entity.ts';
import {
  appearancePreferencesSchema,
  defaultAppearancePreferences
} from './entities/appearance-preferences.entity.ts';
import type { AppearancePreferences } from './entities/appearance-preferences.entity.ts';
import {
  concurrencySettingsSchema,
  defaultConcurrencySettings
} from './entities/concurrency-settings.entity.ts';
import type { ConcurrencySettings } from './entities/concurrency-settings.entity.ts';
import type { ModelTier } from './entities/llm-settings.entity.ts';
import { materialSettingsSchema } from './entities/material-settings.entity.ts';
import type { MaterialSettings } from './entities/material-settings.entity.ts';
import { defaultQuizSettings, quizSettingsSchema } from './entities/quiz-settings.entity.ts';
import type { QuizSettings } from './entities/quiz-settings.entity.ts';
import { reviewSettingsSchema } from './entities/review-settings.entity.ts';
import type { ReviewSettings } from './entities/review-settings.entity.ts';
import type { UsageReport } from './entities/usage-report.entity.ts';
import { defaultVoiceSettings, voiceSettingsSchema } from './entities/voice-settings.entity.ts';
import type { VoiceSettings } from './entities/voice-settings.entity.ts';
import {
  defaultWorkspacePreferences,
  workspacePreferencesSchema
} from './entities/workspace-preferences.entity.ts';
import type { WorkspacePreferences } from './entities/workspace-preferences.entity.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import { SettingsRepository } from './settings.repository.ts';
import type { PreferenceScope } from './settings.repository.types.ts';
import type { Saved, AppLanguage } from './settings.service.types.ts';
import { parseSetting } from './support/settings-input.ts';

const changes = ['settings'] as const;

const saved: Saved = {};

function appSettingsFrom(values: Record<string, unknown>): AppSettings {
  const username = usernameSchema.safeParse(values.username);

  return {
    ...(username.success && { username: username.data }),
    language: values.language === Language.ITALIAN ? Language.ITALIAN : Language.ENGLISH,
    appearance:
      values.appearance === Appearance.SYSTEM
        ? Appearance.SYSTEM
        : values.appearance === Appearance.LIGHT
          ? Appearance.LIGHT
          : Appearance.DARK,
    zoomPercent: typeof values.zoomPercent === 'number' ? values.zoomPercent : 100,
    onboarded: values.onboarded === true
  };
}

/** Reads and applies workspace and application preferences. */
@Injectable()
export class SettingsService implements AiPreferences, OnApplicationBootstrap {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SettingsRepository,
    private readonly admission: AdmissionService,
    private readonly usageReports: UsageService,
    private readonly models: ModelSettingsService
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.admission.configure(await this.concurrencySettings());
  }

  voiceSettings(): Promise<VoiceSettings> {
    return this.database.read((tx) =>
      this.stored(tx, 'voice', voiceSettingsSchema, defaultVoiceSettings)
    );
  }

  async saveVoiceSettings(input: VoiceSettingsPatch): Promise<Saved> {
    const value = parseSetting(voiceSettingsPatchSchema, input, 'Invalid voice settings');

    return this.write((tx) => this.repository.patch(tx, 'voice', value));
  }

  async usage(input: UsageQuery): Promise<UsageReport> {
    const report = await this.usageReports.report(input);

    return {
      ...report,
      providers: [...report.providers],
      models: [...report.models],
      agents: [...report.agents],
      days: [...report.days]
    };
  }

  agentRules(): Promise<AgentRules> {
    return this.database.read((tx) =>
      this.stored(tx, 'agent-rules', agentRulesSchema, defaultAgentRules)
    );
  }

  async saveAgentRules(input: AgentRules): Promise<Saved> {
    const value = parseSetting(agentRulesSchema, input, 'Invalid agent rules');

    return this.write((tx) => this.repository.replace(tx, 'agent-rules', value));
  }

  quizSettings(): Promise<QuizSettings> {
    return this.database.read((tx) => this.quizSettingsInTransaction(tx));
  }

  async saveQuizSettings(input: QuizSettings): Promise<Saved> {
    const value = parseSetting(quizSettingsSchema, input, 'Invalid quiz settings');

    return this.write((tx) => this.repository.replace(tx, 'quiz', value));
  }

  workspacePreferences(): Promise<WorkspacePreferences> {
    return this.database.read((tx) => this.workspacePreferencesInTransaction(tx));
  }

  async saveWorkspacePreferences(input: WorkspacePreferences): Promise<Saved> {
    const value = parseSetting(workspacePreferencesSchema, input, 'Invalid workspace preferences');

    return this.write((tx) => this.repository.replace(tx, 'workspace', value));
  }

  /** The conversion strategy the user prefers for turning sources into text. */
  async textConversionStrategy(
    tx?: Transaction
  ): Promise<WorkspacePreferences['textConversionStrategy']> {
    const preferences = tx
      ? await this.workspacePreferencesInTransaction(tx)
      : await this.workspacePreferences();

    return preferences.textConversionStrategy;
  }

  concurrencySettings(): Promise<ConcurrencySettings> {
    return this.database.read((tx) =>
      this.stored(tx, 'concurrency', concurrencySettingsSchema, defaultConcurrencySettings)
    );
  }

  /** The shared model capacity changes only after the new limits are committed. */
  async saveConcurrencySettings(input: ConcurrencySettings): Promise<Saved> {
    const value = parseSetting(concurrencySettingsSchema, input, 'Invalid concurrency settings');

    await this.write((tx) => this.repository.replace(tx, 'concurrency', value));
    this.admission.configure(value);

    return Promise.resolve(saved);
  }

  appearancePreferences(): Promise<AppearancePreferences> {
    return this.database.read((tx) =>
      this.stored(tx, 'appearance', appearancePreferencesSchema, defaultAppearancePreferences)
    );
  }

  async saveAppearancePreferences(input: AppearancePreferencesPatch): Promise<Saved> {
    const value = parseSetting(
      appearancePreferencesPatchSchema,
      input,
      'Invalid appearance preferences'
    );

    return this.write((tx) => this.repository.patch(tx, 'appearance', value));
  }

  async appSettings(): Promise<AppSettings> {
    return this.database.read(async (tx) =>
      appSettingsFrom(await this.repository.preference(tx, 'app'))
    );
  }

  reviewSettings(): Promise<ReviewSettings> {
    return this.database.read((tx) => this.reviewSettingsInTransaction(tx));
  }

  async saveAppSettings(input: AppSettings): Promise<Saved> {
    const value = parseSetting(appSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.patch(tx, 'app', value));
  }

  /** The browser's initial language never replaces a saved choice. */
  async adoptLanguage(input: Language): Promise<Saved> {
    const language = parseSetting(appSettingsSchema.shape.language, input, 'Invalid language');

    return this.write(async (tx) => {
      if ((await this.repository.preference(tx, 'app')).language === undefined)
        await this.repository.patch(tx, 'app', { language });
    });
  }

  async saveReviewSettings(input: ReviewSettings): Promise<Saved> {
    const value = parseSetting(reviewSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.replace(tx, 'review', value));
  }

  async materialSettings(): Promise<MaterialSettings> {
    return this.database.read(async (tx) => ({
      sift: (await this.repository.preference(tx, 'material')).sift !== false
    }));
  }

  async saveMaterialSettings(input: MaterialSettings): Promise<Saved> {
    const value = parseSetting(materialSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.replace(tx, 'material', value));
  }

  async language(): Promise<Language> {
    return Promise.resolve((await this.appSettings()).language);
  }

  async selectedKey(tier: ModelTier) {
    return this.models.selectedKey(tier);
  }

  modelFor(tier: ModelTier): Promise<string | undefined> {
    return this.models.modelFor(tier);
  }

  async agentRule(key: AgentRuleKey): Promise<string> {
    return Promise.resolve((await this.agentRules())[key]);
  }

  async appLanguage(tx: Transaction): Promise<AppLanguage> {
    return appSettingsFrom(await this.repository.preference(tx, 'app')).language ===
      Language.ITALIAN
      ? 'italian'
      : 'english';
  }

  async quizSettingsInTransaction(tx: Transaction): Promise<QuizSettings> {
    return this.stored(tx, 'quiz', quizSettingsSchema, defaultQuizSettings);
  }

  async reviewSettingsInTransaction(tx: Transaction): Promise<ReviewSettings> {
    const values = await this.repository.preference(tx, 'review');

    return {
      newCardsPerDay: typeof values.newCardsPerDay === 'number' ? values.newCardsPerDay : 20
    };
  }

  async workspacePreferencesInTransaction(tx: Transaction): Promise<WorkspacePreferences> {
    return this.stored(tx, 'workspace', workspacePreferencesSchema, defaultWorkspacePreferences);
  }

  private async stored<S extends z.ZodType>(
    tx: Transaction,
    scope: PreferenceScope,
    schema: S,
    defaults: z.output<S> & object
  ): Promise<z.output<S>> {
    const parsed = schema.safeParse({
      ...defaults,
      ...(await this.repository.preference(tx, scope))
    });

    return parsed.success ? parsed.data : defaults;
  }

  private async write(run: (tx: Transaction) => void): Promise<Saved> {
    await this.database.transaction(changes, run);

    return saved;
  }
}
