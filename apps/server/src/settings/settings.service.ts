import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import {
  agentRulesSchema,
  Appearance,
  appearancePreferencesPatchSchema,
  appearancePreferencesSchema,
  appSettingsSchema,
  chatGptModelIds,
  concurrencySettingsSchema,
  defaultAgentRules,
  defaultAppearancePreferences,
  defaultConcurrencySettings,
  defaultQuizSettings,
  defaultVoiceSettings,
  defaultWorkspacePreferences,
  Language,
  llmSettingsSchema,
  LlmModel,
  LlmProvider,
  materialSettingsSchema,
  modelTiers,
  quizSettingsSchema,
  reviewSettingsSchema,
  saveModelTierSchema,
  StudyError,
  tierSetupSchema,
  voiceSettingsPatchSchema,
  voiceSettingsSchema,
  workspacePreferencesSchema
} from '@study/contracts';
import type {
  AgentRuleKey,
  AgentRules,
  AppearancePreferences,
  AppearancePreferencesPatch,
  AppSettings,
  ConcurrencySettings,
  LlmSettings,
  MaterialSettings,
  ModelCatalogRefresh,
  ModelCatalogView,
  ModelSelection,
  ModelSuggestions,
  ModelTier,
  ModelUpdate,
  QuizSettings,
  ReviewSettings,
  SaveModelTierInput,
  TierSetup,
  UsageQuery,
  UsageReport,
  VoiceSettings,
  VoiceSettingsPatch,
  WorkspacePreferences
} from '@study/contracts';
import type { z } from 'zod';

import { AuthService } from '../auth/auth.service.ts';
import { AdmissionService } from '../core/ai/admission.service.ts';
import type { AiPreferences } from '../core/ai/ai.tokens.ts';
import { ModelPolicyService } from '../core/ai/model-policy.service.ts';
import {
  ChatGptCatalog,
  recommendChatGptModel
} from '../core/ai/providers/chatgpt/chatgpt-catalog.service.ts';
import { ChatGptSession } from '../core/ai/providers/chatgpt/chatgpt-session.service.ts';
import { STUDY_OPTIONS } from '../core/config/config.tokens.ts';
import type { StudyOptions } from '../core/config/config.tokens.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { UsageService } from '../core/observability/usage.service.ts';
import { SettingsRepository } from './settings.repository.ts';
import type {
  CatalogIdentities,
  CatalogIdentity,
  CatalogSnapshot,
  PreferenceScope
} from './settings.repository.ts';
import { ApiKeyCatalogStrategy } from './strategies/api-key-catalog.strategy.ts';
import type { ProviderCatalog } from './strategies/api-key-catalog.strategy.ts';

export type Saved = Record<string, never>;

export type AppLanguage = 'english' | 'italian';

type Catalog = Readonly<Record<string, readonly string[]>>;

const changes = ['settings'] as const;

const saved: Saved = {};

const defaultModels = { tiny: LlmModel.LUNA, medium: LlmModel.SOL, smart: LlmModel.SOL } as const;

function sameNotice(a: ModelUpdate, b: ModelUpdate) {
  return (
    a.tier === b.tier &&
    a.provider === b.provider &&
    a.previousModel === b.previousModel &&
    a.model === b.model
  );
}

/** The retired family resolves to Sol; a disabled model is dropped from the selection. */
function withoutRetired(setup: TierSetup, policy: ModelPolicyService): TierSetup {
  if (typeof setup.provider === 'string')
    return policy.allows(setup.model) ? setup : { provider: setup.provider };

  return setup.model === LlmModel.ASTRA ||
    !policy.allows(typeof setup.model === 'string' ? setup.model : undefined)
    ? { ...setup, model: LlmModel.SOL }
    : setup;
}

function llmSettingsFrom(values: Record<string, unknown>, policy: ModelPolicyService): LlmSettings {
  const setup = (tier: ModelTier): TierSetup => {
    const value = values[tier];
    const parsed = tierSetupSchema.safeParse(value);

    if (parsed.success) return withoutRetired(parsed.data, policy);

    return withoutRetired(
      {
        provider: LlmProvider.CHAT_GPT,
        model: Object.values(LlmModel).find((model) => model === value)
      },
      policy
    );
  };

  return { tiny: setup('tiny'), medium: setup('medium'), smart: setup('smart') };
}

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

/** The provider and model a tier uses; ChatGPT work ignores tiers set to an API-key provider. */
function selectedModel(settings: LlmSettings, tier: ModelTier, requiredProvider?: LlmProvider) {
  const setup = settings[tier];

  if (typeof setup.provider === 'string' && requiredProvider !== LlmProvider.CHAT_GPT)
    return { provider: setup.provider, modelId: setup.model };

  const model =
    typeof setup.provider === 'string' ? defaultModels[tier] : (setup.model ?? defaultModels[tier]);

  return {
    provider: LlmProvider.CHAT_GPT,
    modelId: typeof model === 'string' ? model : chatGptModelIds[model]
  };
}

function stillSelected(settings: LlmSettings, notice: ModelUpdate) {
  const current = selectedModel(settings, notice.tier);

  return current.provider === notice.provider && current.modelId === notice.previousModel;
}

/** The snapshot without ChatGPT entries recorded for a different account. */
function accountCatalog(snapshot: CatalogSnapshot, account: string | null): CatalogSnapshot {
  if ((snapshot.chatAccount ?? null) === account) return snapshot;

  const { [String(LlmProvider.CHAT_GPT)]: _chat, ...catalog } = snapshot.catalog;
  const otherProvider = (notice: ModelUpdate) => notice.provider !== LlmProvider.CHAT_GPT;

  return {
    ...snapshot,
    catalog,
    recommendations: snapshot.recommendations.filter(otherProvider),
    dismissed: snapshot.dismissed.filter(otherProvider)
  };
}

function tierDefaults(catalog: ProviderCatalog) {
  return Object.fromEntries(
    modelTiers.flatMap((tier) => {
      const id = catalog.recommend(undefined, tier);

      return id ? [[tier, id]] : [];
    })
  );
}

/** Offers for each tier whose selected model its provider's catalog would replace. */
function catalogRecommendations(
  settings: LlmSettings,
  catalogs: ReadonlyMap<string, ProviderCatalog>,
  previous: CatalogIdentities
): ModelUpdate[] {
  return modelTiers.flatMap((tier) => {
    const { provider, modelId } = selectedModel(settings, tier);
    const model = catalogs.get(String(provider))?.recommend(modelId, tier, previous[provider]);

    return model && model !== modelId
      ? [{ tier, provider, model, ...(modelId === undefined ? {} : { previousModel: modelId }) }]
      : [];
  });
}

/** Offers for a provider's new default model, once its catalog has been seen before. */
function newlySuggested(settings: LlmSettings, previous: Catalog, suggestions: ModelSuggestions) {
  return modelTiers.flatMap((tier) => {
    const { provider, modelId } = selectedModel(settings, tier);
    const known = previous[String(provider)];
    const model = suggestions[String(provider)]?.[tier];

    return known?.length && model && modelId && !known.includes(model) && model !== modelId
      ? [{ tier, provider, model, previousModel: modelId }]
      : [];
  });
}

/** Keeps the identity of each selected model a provider stopped listing. */
function retainSelectedIdentities(
  settings: LlmSettings,
  previous: CatalogIdentities,
  incoming: CatalogIdentities
) {
  const merged: Record<string, CatalogIdentity[]> = { ...previous, ...incoming };

  for (const tier of modelTiers) {
    const { provider, modelId } = selectedModel(settings, tier);
    const key = String(provider);
    const current = merged[key];

    if (!modelId || !current || current.some(({ id }) => id === modelId)) continue;

    const kept = previous[key]?.find(({ id }) => id === modelId);

    if (kept) merged[key] = [...current, kept];
  }

  return merged;
}

/** Resolves with the value, or undefined for an expected failure; defects still reject. */
function expected<T>(promise: Promise<T>): Promise<T | undefined> {
  return promise.catch((error: unknown) => {
    if (!(error instanceof StudyError)) throw error;

    return undefined;
  });
}

function parse<S extends z.ZodType>(schema: S, value: unknown, message: string): z.output<S> {
  const parsed = schema.safeParse(value);

  if (!parsed.success) throw new StudyError('invalid_input', message, { cause: parsed.error });

  return parsed.data;
}

interface CatalogRefresh {
  readonly catalog: Catalog;
  readonly recommendations: readonly ModelUpdate[];
  readonly suggestions: ModelSuggestions;
  readonly identities: CatalogIdentities;
  readonly chatAccount: string | null;
}

/**
 * User preferences, the model chosen for each tier and the model catalog offers. Each scope reads
 * as its saved values over the defaults, so a stored record that fails validation reads as the
 * defaults rather than failing.
 */
@Injectable()
export class SettingsService implements AiPreferences, OnApplicationBootstrap {
  private readonly logger = new Logger(SettingsService.name);
  private refreshing: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SettingsRepository,
    private readonly auth: AuthService,
    private readonly admission: AdmissionService,
    private readonly session: ChatGptSession,
    private readonly chatCatalog: ChatGptCatalog,
    private readonly apiCatalog: ApiKeyCatalogStrategy,
    private readonly usageReports: UsageService,
    private readonly policy: ModelPolicyService,
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions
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
    const value = parse(voiceSettingsPatchSchema, input, 'Invalid voice settings');

    return this.write((tx) => this.repository.patch(tx, 'voice', value));
  }

  saveModelTier(input: SaveModelTierInput): Promise<Saved> {
    const { tier, setup } = parse(saveModelTierSchema, input, 'Invalid model selection');

    return this.withAccount((account) =>
      this.write((tx) => {
        const current = this.savedLlmSettings(tx);

        this.validateChoice(setup, current[tier], this.visibleCatalog(tx, account).catalog);
        this.repository.replace(tx, 'llm', {
          ...current,
          [tier]: withoutRetired(setup, this.policy)
        });
      })
    );
  }

  /** Offers for selections still in place that the user has not dismissed. */
  async modelUpdates(): Promise<ModelUpdate[]> {
    if (!this.options.modelUpdateNotices) return [];

    const account = (await this.session.accountKey()) ?? null;

    return this.database.read((tx) => {
      const { recommendations, dismissed } = this.visibleCatalog(tx, account);
      const settings = this.savedLlmSettings(tx);
      const open = (notice: ModelUpdate) =>
        stillSelected(settings, notice) && !dismissed.some((entry) => sameNotice(entry, notice));

      return recommendations.filter(open);
    });
  }

  modelCatalog(): Promise<ModelCatalogView> {
    return this.withAccount((account) =>
      this.database.read((tx) => {
        const { catalog, recommendations, suggestions } = this.visibleCatalog(tx, account);
        const settings = this.savedLlmSettings(tx);

        return {
          models: catalog,
          suggestions: suggestions ?? {},
          recommendations: recommendations.filter((notice) => stillSelected(settings, notice))
        };
      })
    );
  }

  /** One refresh at a time; a second request waits for the first rather than racing it. */
  refreshModelCatalog(): Promise<ModelCatalogRefresh> {
    const next = this.refreshing.then(
      () => this.refresh(),
      () => this.refresh()
    );

    this.refreshing = next;

    return next;
  }

  applyModelUpdate(input: ModelUpdate): Promise<Saved> {
    return this.updateModel(input, true);
  }

  dismissModelUpdate(input: ModelUpdate): Promise<Saved> {
    return this.updateModel(input, false);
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
    const value = parse(agentRulesSchema, input, 'Invalid agent rules');

    return this.write((tx) => this.repository.replace(tx, 'agent-rules', value));
  }

  quizSettings(): QuizSettings {
    return this.database.read((tx) => this.quizSettingsInTransaction(tx));
  }

  saveQuizSettings(input: QuizSettings): Saved {
    const value = parse(quizSettingsSchema, input, 'Invalid quiz settings');

    return this.write((tx) => this.repository.replace(tx, 'quiz', value));
  }

  workspacePreferences(): WorkspacePreferences {
    return this.database.read((tx) => this.workspacePreferencesInTransaction(tx));
  }

  saveWorkspacePreferences(input: WorkspacePreferences): Saved {
    const value = parse(workspacePreferencesSchema, input, 'Invalid workspace preferences');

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
    const value = parse(concurrencySettingsSchema, input, 'Invalid concurrency settings');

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
    const value = parse(appearancePreferencesPatchSchema, input, 'Invalid appearance preferences');

    return this.write((tx) => this.repository.patch(tx, 'appearance', value));
  }

  appSettings(): AppSettings {
    return this.database.read((tx) => appSettingsFrom(this.repository.preference(tx, 'app')));
  }

  llmSettings(): LlmSettings {
    return this.database.read((tx) => this.savedLlmSettings(tx));
  }

  reviewSettings(): ReviewSettings {
    return this.database.read((tx) => this.reviewSettingsInTransaction(tx));
  }

  saveAppSettings(input: AppSettings): Saved {
    const value = parse(appSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.replace(tx, 'app', value));
  }

  saveLlmSettings(input: LlmSettings): Promise<Saved> {
    const value = parse(llmSettingsSchema, input, 'Invalid settings');

    return this.withAccount((account) =>
      this.write((tx) => {
        const catalog = this.visibleCatalog(tx, account).catalog;
        const current = this.savedLlmSettings(tx);

        for (const tier of modelTiers) this.validateChoice(value[tier], current[tier], catalog);

        this.repository.replace(tx, 'llm', {
          tiny: withoutRetired(value.tiny, this.policy),
          medium: withoutRetired(value.medium, this.policy),
          smart: withoutRetired(value.smart, this.policy)
        });
      })
    );
  }

  saveReviewSettings(input: ReviewSettings): Saved {
    const value = parse(reviewSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.replace(tx, 'review', value));
  }

  materialSettings(): MaterialSettings {
    return this.database.read((tx) => ({
      sift: this.repository.preference(tx, 'material').sift !== false
    }));
  }

  saveMaterialSettings(input: MaterialSettings): Saved {
    const value = parse(materialSettingsSchema, input, 'Invalid settings');

    return this.write((tx) => this.repository.replace(tx, 'material', value));
  }

  language(): Promise<Language> {
    return Promise.resolve(this.appSettings().language);
  }

  /** The configured model for a tier; an unavailable choice is a `config` error. */
  model(tier: ModelTier, requiredProvider?: LlmProvider): ModelSelection {
    try {
      const selection = selectedModel(this.llmSettings(), tier, requiredProvider);

      if (typeof selection.provider === 'string') this.auth.requireProvider(selection.provider);

      if (!selection.modelId) throw new StudyError('config', 'Select a model in settings');

      return { ...selection, modelId: selection.modelId };
    } catch (error) {
      throw error instanceof StudyError && error.kind !== 'invalid_input'
        ? error
        : new StudyError('config', 'Invalid configured model', { cause: error });
    }
  }

  modelFor(tier: ModelTier): Promise<string | undefined> {
    return Promise.resolve(selectedModel(this.llmSettings(), tier, LlmProvider.CHAT_GPT).modelId);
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

  private savedLlmSettings(tx: Transaction): LlmSettings {
    return llmSettingsFrom(this.repository.preference(tx, 'llm'), this.policy);
  }

  private visibleCatalog(tx: Transaction, account: string | null): CatalogSnapshot {
    return accountCatalog(this.repository.catalogSnapshot(tx), account);
  }

  private async withAccount<T>(run: (account: string | null) => T): Promise<T> {
    return run((await this.session.accountKey()) ?? null);
  }

  private validateChoice(setup: TierSetup, current: TierSetup, catalog: Catalog): void {
    if (typeof setup.provider === 'string') this.auth.requireProvider(setup.provider);

    if (setup.model === undefined) return;

    const id = typeof setup.model === 'number' ? chatGptModelIds[setup.model] : setup.model;
    const available =
      catalog[String(setup.provider)] ??
      (setup.provider === LlmProvider.CHAT_GPT ? Object.values(chatGptModelIds) : []);
    const unchanged = current.provider === setup.provider && current.model === setup.model;

    if (!this.policy.allows(id) || (!unchanged && !available.includes(id)))
      throw new StudyError('invalid_input', 'Unknown provider model');
  }

  private updateModel(notice: ModelUpdate, apply: boolean): Promise<Saved> {
    return this.withAccount((account) =>
      this.write((tx) => {
        const stored = this.repository.catalogSnapshot(tx);
        const snapshot = accountCatalog(stored, account);
        const settings = this.savedLlmSettings(tx);
        const current = selectedModel(settings, notice.tier);

        if (apply && current.provider === notice.provider && current.modelId === notice.model)
          return;

        if (
          !snapshot.recommendations.some((entry) => sameNotice(entry, notice)) ||
          !stillSelected(settings, notice) ||
          snapshot.dismissed.some((entry) => sameNotice(entry, notice)) ||
          !snapshot.catalog[String(notice.provider)]?.includes(notice.model)
        ) {
          if (apply) throw new StudyError('invalid_input', 'Model recommendation has changed');

          return;
        }

        if (apply)
          this.repository.replace(tx, 'llm', {
            ...settings,
            [notice.tier]: { provider: notice.provider, model: notice.model }
          });
        else
          this.repository.saveCatalogSnapshot(tx, {
            ...stored,
            dismissed: [...stored.dismissed, notice]
          });
      })
    );
  }

  private async refresh(): Promise<ModelCatalogRefresh> {
    const startedAccount = (await this.session.accountKey()) ?? null;
    const [api, chat] = await this.fetchCatalogs(startedAccount);
    const currentAccount = (await this.session.accountKey()) ?? null;
    const catalogs = new Map<string, ProviderCatalog>(api ?? []);
    const matchingChat = chat && currentAccount === startedAccount ? chat : undefined;

    if (matchingChat)
      catalogs.set(String(LlmProvider.CHAT_GPT), {
        models: matchingChat,
        identities: [],
        recommend: (id) => recommendChatGptModel(matchingChat, id)
      });

    this.recordRefresh(catalogs, api ?? [], currentAccount);

    return { apiAvailable: !!api, chatAvailable: !currentAccount || !!matchingChat };
  }

  private async fetchCatalogs(account: string | null) {
    const [api, chat] = await Promise.all([
      expected(this.apiCatalog.catalogs(this.auth.providerIds())),
      account ? expected(this.chatCatalog.models()) : Promise.resolve(undefined)
    ]);

    if (!api || (account && !chat)) this.logger.warn('model.update.record.failure');

    return [api, chat] as const;
  }

  private recordRefresh(
    catalogs: ReadonlyMap<string, ProviderCatalog>,
    api: readonly (readonly [string, ProviderCatalog])[],
    currentAccount: string | null
  ): void {
    this.write((tx) =>
      this.saveRefresh(tx, {
        catalog: Object.fromEntries(
          [...catalogs].map(([id, catalog]) => [id, [...catalog.models]])
        ),
        recommendations: catalogRecommendations(
          this.savedLlmSettings(tx),
          catalogs,
          this.repository.catalogSnapshot(tx).identities ?? {}
        ),
        suggestions: Object.fromEntries(
          api.map(([provider, catalog]) => [provider, tierDefaults(catalog)])
        ),
        identities: Object.fromEntries(
          api.map(([provider, catalog]) => [provider, [...catalog.identities]])
        ),
        chatAccount: currentAccount
      })
    );
  }

  /** Merges a refresh into the snapshot, keeping offers the new catalog does not contradict. */
  private saveRefresh(tx: Transaction, refresh: CatalogRefresh): void {
    const stored = this.repository.catalogSnapshot(tx);
    const previous = accountCatalog(stored, refresh.chatAccount);
    const settings = this.savedLlmSettings(tx);
    const candidates = [
      ...refresh.recommendations,
      ...newlySuggested(settings, previous.catalog, refresh.suggestions).filter(
        (entry) => !refresh.recommendations.some(({ tier }) => tier === entry.tier)
      )
    ];
    const discovered = Object.fromEntries(
      Object.entries(refresh.catalog).flatMap(([provider, ids]) =>
        ids.length || provider in previous.catalog ? [[provider, [...ids]]] : []
      )
    );
    const next: CatalogSnapshot = {
      catalog: { ...previous.catalog, ...discovered },
      chatAccount: refresh.chatAccount,
      recommendations: [
        ...previous.recommendations.filter(
          (entry) =>
            stillSelected(settings, entry) &&
            !candidates.some(({ tier }) => tier === entry.tier) &&
            (refresh.catalog[String(entry.provider)]?.includes(entry.model) ?? true)
        ),
        ...candidates
      ],
      dismissed: previous.dismissed,
      identities: retainSelectedIdentities(settings, previous.identities ?? {}, refresh.identities),
      suggestions: { ...previous.suggestions, ...refresh.suggestions }
    };

    if (JSON.stringify(stored) !== JSON.stringify(next))
      this.repository.saveCatalogSnapshot(tx, next);
  }
}
