import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { z } from 'zod';

import { AdmissionService } from '#core/ai';
import type { AiPreferences } from '#core/ai';
import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import type { BackupHooks } from '#core/backups/backup-participant.decorator';
import { BackupsService } from '#core/backups/backups.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { HttpFetch } from '#core/http/http-fetch.service';
import { UsageService } from '#core/observability/usage.service';

import type { UsageQuery } from './dto/query-usage.dto.ts';
import { appearancePreferencesPatchSchema } from './dto/save-appearance-preferences.dto.ts';
import type { AppearancePreferencesPatch } from './dto/save-appearance-preferences.dto.ts';
import { connectTursoSchema, saveStorageSettingsSchema } from './dto/save-storage-settings.dto.ts';
import type { ConnectTurso, SaveStorageSettings } from './dto/save-storage-settings.dto.ts';
import { voiceSettingsPatchSchema } from './dto/save-voice-settings.dto.ts';
import type { VoiceSettingsPatch } from './dto/save-voice-settings.dto.ts';
import { agentRulesSchema, defaultAgentRules } from './entities/agent-rules.entity.ts';
import type { AgentRuleKey, AgentRules } from './entities/agent-rules.entity.ts';
import { Appearance, appSettingsSchema, Language } from './entities/app-settings.entity.ts';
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
import { storageSettingsSchema, tursoUploadSchema } from './entities/storage-settings.entity.ts';
import type {
  StorageSettings,
  TursoConnection,
  TursoUpload
} from './entities/storage-settings.entity.ts';
import type { UsageReport } from './entities/usage-report.entity.ts';
import { defaultVoiceSettings, voiceSettingsSchema } from './entities/voice-settings.entity.ts';
import type { VoiceSettings } from './entities/voice-settings.entity.ts';
import {
  defaultWorkspacePreferences,
  workspacePreferencesSchema
} from './entities/workspace-preferences.entity.ts';
import type { WorkspacePreferences } from './entities/workspace-preferences.entity.ts';
import * as featureErrors from './errors.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import { SettingsRepository } from './settings.repository.ts';
import type { PreferenceScope } from './settings.repository.types.ts';
import type { Saved, AppLanguage } from './settings.service.types.ts';
import { parseSetting } from './support/settings-input.ts';
import { tursoOrigin } from './support/turso-database.ts';
import { downloadTursoSnapshot, holdsTursoSnapshot } from './support/turso-snapshot.ts';

const changes = ['settings'] as const;

const saved: Saved = {};

const tursoTokenSchema = z.object({ token: z.string().min(1) });

/** The upload this device last began to publish, kept until it is recorded or replaced. */
const pendingTursoUploadSchema = z.object({ pendingUpload: tursoUploadSchema });

function appSettingsFrom(values: Record<string, unknown>): AppSettings {
  return {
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
@BackupParticipant()
export class SettingsService implements AiPreferences, BackupHooks, OnApplicationBootstrap {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SettingsRepository,
    private readonly admission: AdmissionService,
    private readonly usageReports: UsageService,
    private readonly models: ModelSettingsService,
    private readonly http: HttpFetch,
    private readonly backups: BackupsService
  ) {}

  onApplicationBootstrap(): void {
    this.admission.configure(this.concurrencySettings());
  }

  voiceSettings(): VoiceSettings {
    return this.database.read((tx) =>
      this.stored(tx, 'voice', voiceSettingsSchema, defaultVoiceSettings)
    );
  }

  saveVoiceSettings(input: VoiceSettingsPatch): Saved {
    const value = parseSetting(voiceSettingsPatchSchema, input, 'Invalid voice settings');

    return this.write((tx) => this.repository.patch(tx, 'voice', value));
  }

  usage(input: UsageQuery): UsageReport {
    const report = this.usageReports.report(input);

    return {
      ...report,
      providers: [...report.providers],
      models: [...report.models],
      agents: [...report.agents],
      days: [...report.days]
    };
  }

  agentRules(): AgentRules {
    return this.database.read((tx) =>
      this.stored(tx, 'agent-rules', agentRulesSchema, defaultAgentRules)
    );
  }

  saveAgentRules(input: AgentRules): Saved {
    const value = parseSetting(agentRulesSchema, input, 'Invalid agent rules');

    return this.write((tx) => this.repository.replace(tx, 'agent-rules', value));
  }

  quizSettings(): QuizSettings {
    return this.database.read((tx) => this.quizSettingsInTransaction(tx));
  }

  saveQuizSettings(input: QuizSettings): Saved {
    const value = parseSetting(quizSettingsSchema, input, 'Invalid quiz settings');

    return this.write((tx) => this.repository.replace(tx, 'quiz', value));
  }

  workspacePreferences(): WorkspacePreferences {
    return this.database.read((tx) => this.workspacePreferencesInTransaction(tx));
  }

  saveWorkspacePreferences(input: WorkspacePreferences): Saved {
    const value = parseSetting(workspacePreferencesSchema, input, 'Invalid workspace preferences');

    return this.write((tx) => this.repository.replace(tx, 'workspace', value));
  }

  /** The conversion strategy the user prefers for turning sources into text. */
  textConversionStrategy(tx?: Transaction): WorkspacePreferences['textConversionStrategy'] {
    const preferences = tx
      ? this.workspacePreferencesInTransaction(tx)
      : this.workspacePreferences();

    return preferences.textConversionStrategy;
  }

  concurrencySettings(): ConcurrencySettings {
    return this.database.read((tx) =>
      this.stored(tx, 'concurrency', concurrencySettingsSchema, defaultConcurrencySettings)
    );
  }

  /** The shared model capacity changes only after the new limits are committed. */
  saveConcurrencySettings(input: ConcurrencySettings): Promise<Saved> {
    const value = parseSetting(concurrencySettingsSchema, input, 'Invalid concurrency settings');

    this.write((tx) => this.repository.replace(tx, 'concurrency', value));
    this.admission.configure(value);

    return Promise.resolve(saved);
  }

  appearancePreferences(): AppearancePreferences {
    return this.database.read((tx) =>
      this.stored(tx, 'appearance', appearancePreferencesSchema, defaultAppearancePreferences)
    );
  }

  saveAppearancePreferences(input: AppearancePreferencesPatch): Saved {
    const value = parseSetting(
      appearancePreferencesPatchSchema,
      input,
      'Invalid appearance preferences'
    );

    return this.write((tx) => this.repository.patch(tx, 'appearance', value));
  }

  appSettings(): AppSettings {
    return this.database.read((tx) => appSettingsFrom(this.repository.preference(tx, 'app')));
  }

  reviewSettings(): ReviewSettings {
    return this.database.read((tx) => this.reviewSettingsInTransaction(tx));
  }

  saveAppSettings(input: AppSettings): Saved {
    const value = parseSetting(appSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.replace(tx, 'app', value));
  }

  /**
   * Saves `language` for a library that has never saved one, such as a new library, so the
   * language its first run speaks is the one it keeps; a saved language, English included, stays.
   */
  adoptLanguage(input: Language): Saved {
    const language = parseSetting(appSettingsSchema.shape.language, input, 'Invalid language');

    return this.write((tx) => {
      if (this.repository.preference(tx, 'app').language === undefined)
        this.repository.patch(tx, 'app', { language });
    });
  }

  saveReviewSettings(input: ReviewSettings): Saved {
    const value = parseSetting(reviewSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.replace(tx, 'review', value));
  }

  materialSettings(): MaterialSettings {
    return this.database.read((tx) => ({
      sift: this.repository.preference(tx, 'material').sift !== false
    }));
  }

  saveMaterialSettings(input: MaterialSettings): Saved {
    const value = parseSetting(materialSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.replace(tx, 'material', value));
  }

  storageSettings(): StorageSettings {
    return this.database.read((tx) =>
      this.stored(tx, 'storage', storageSettingsSchema, { mode: null })
    );
  }

  /** Keeps the library on this device only: a connected database's token is forgotten, its copy left as it is. */
  saveStorageSettings(input: SaveStorageSettings): Saved {
    const value = parseSetting(saveStorageSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => {
      this.repository.replace(tx, 'storage', value);
      this.repository.replace(tx, 'private.turso', {});
    });
  }

  /**
   * Saves a Turso database only after its credentials answered a query; the token stays private.
   * Reconnecting to the same database keeps its last upload and the one being published, which
   * describe no other database. Reports whether the database already holds an uploaded library.
   */
  async connectTurso(input: ConnectTurso): Promise<TursoConnection> {
    const { url, token } = parseSetting(connectTursoSchema, input, 'Invalid Turso connection');
    const origin = tursoOrigin(url);
    const hasLibrary = await holdsTursoSnapshot({ fetch: this.http.fetch, origin, token });

    this.write((tx) => {
      const current = this.stored(tx, 'storage', storageSettingsSchema, { mode: null });
      const same = current.mode === 'turso' && current.url === origin;

      this.repository.replace(tx, 'storage', {
        mode: 'turso',
        url: origin,
        lastUpload: same ? current.lastUpload : undefined
      });

      if (same) this.repository.patch(tx, 'private.turso', { token });
      else this.repository.replace(tx, 'private.turso', { token });
    });

    return { hasLibrary };
  }

  /** A Turso connection without this device's token, as a connected library's export imports. */
  tursoTokenMissing(): boolean {
    return this.database.read(
      (tx) =>
        this.stored(tx, 'storage', storageSettingsSchema, { mode: null }).mode === 'turso' &&
        !tursoTokenSchema.safeParse(this.repository.preference(tx, 'private.turso')).success
    );
  }

  /**
   * Records, privately, an upload about to become the connected database's snapshot, so this
   * device still knows it as its own if the reply is lost. A previous such upload that is the
   * snapshot it replaces is this device's last upload, and is recorded as one first.
   */
  beginTursoUpload(upload: TursoUpload, replaced: string | null): void {
    this.write((tx) => {
      const pending = this.pendingTursoUpload(tx);

      if (pending && pending.revision === replaced)
        this.repository.patch(tx, 'storage', { lastUpload: pending });

      this.repository.patch(tx, 'private.turso', { pendingUpload: upload });
    });
  }

  /** Records the snapshot the connected Turso database received last. */
  recordTursoUpload(upload: TursoUpload): void {
    this.write((tx) => {
      const { token } = this.repository.preference(tx, 'private.turso');

      this.repository.patch(tx, 'storage', { lastUpload: upload });
      this.repository.replace(tx, 'private.turso', { token });
    });
  }

  /**
   * Downloads the connected database's snapshot and stages it to replace this library at the
   * next start. The image passes the same validation as a manual import; only then does the
   * staged copy receive this device's connection, so it starts connected, with the downloaded
   * revision as its last upload. The token is written to that local file and nowhere else.
   */
  async downloadFromTurso(): Promise<void> {
    const { remote } = this.connectedTurso();
    const { image, upload } = await downloadTursoSnapshot(remote);

    await this.backups.importLibrary(image, (tx) => {
      this.repository.replace(tx, 'storage', {
        mode: 'turso',
        url: remote.origin,
        lastUpload: upload
      });
      this.repository.replace(tx, 'private.turso', { token: remote.token });
    });
  }

  /**
   * The connected database and the revisions this device knows as its own there: its last upload
   * and one it began to publish without recording. Fails as config without a database.
   */
  connectedTurso() {
    const { storage, credentials, pending } = this.database.read((tx) => ({
      storage: this.stored(tx, 'storage', storageSettingsSchema, { mode: null }),
      credentials: tursoTokenSchema.safeParse(this.repository.preference(tx, 'private.turso')),
      pending: this.pendingTursoUpload(tx)
    }));

    if (storage.mode !== 'turso' || !credentials.success)
      throw featureErrors.invalidConfiguration('No Turso database is connected');

    return {
      remote: { fetch: this.http.fetch, origin: storage.url, token: credentials.data.token },
      own: [storage.lastUpload?.revision, pending?.revision]
    };
  }

  private pendingTursoUpload(tx: Transaction): TursoUpload | undefined {
    return pendingTursoUploadSchema.safeParse(this.repository.preference(tx, 'private.turso')).data
      ?.pendingUpload;
  }

  validateBackup(tx: Transaction): boolean {
    return Object.keys(this.repository.preference(tx, 'private.turso')).length === 0;
  }

  /** A library file never carries the Turso token; the database URL is not a secret. */
  sanitizeBackup(tx: Transaction): void {
    this.repository.replace(tx, 'private.turso', {});
  }

  language(): Promise<Language> {
    return Promise.resolve(this.appSettings().language);
  }

  selectedKey(tier: ModelTier) {
    return this.models.selectedKey(tier);
  }

  modelFor(tier: ModelTier): Promise<string | undefined> {
    return this.models.modelFor(tier);
  }

  agentRule(key: AgentRuleKey): Promise<string> {
    return Promise.resolve(this.agentRules()[key]);
  }

  appLanguage(tx: Transaction): AppLanguage {
    return appSettingsFrom(this.repository.preference(tx, 'app')).language === Language.ITALIAN
      ? 'italian'
      : 'english';
  }

  quizSettingsInTransaction(tx: Transaction): QuizSettings {
    return this.stored(tx, 'quiz', quizSettingsSchema, defaultQuizSettings);
  }

  reviewSettingsInTransaction(tx: Transaction): ReviewSettings {
    const values = this.repository.preference(tx, 'review');

    return {
      newCardsPerDay: typeof values.newCardsPerDay === 'number' ? values.newCardsPerDay : 20
    };
  }

  workspacePreferencesInTransaction(tx: Transaction): WorkspacePreferences {
    return this.stored(tx, 'workspace', workspacePreferencesSchema, defaultWorkspacePreferences);
  }

  private stored<S extends z.ZodType>(
    tx: Transaction,
    scope: PreferenceScope,
    schema: S,
    defaults: z.output<S> & object
  ): z.output<S> {
    const parsed = schema.safeParse({ ...defaults, ...this.repository.preference(tx, scope) });

    return parsed.success ? parsed.data : defaults;
  }

  private write(run: (tx: Transaction) => void): Saved {
    this.database.transaction(changes, run);

    return saved;
  }
}
