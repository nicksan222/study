import { Inject, Injectable, Logger } from '@nestjs/common';
import { BulkheadPolicy, FallbackPolicy } from '@nestjs/resilience';

import {
  ChatGptCatalog,
  recommendChatGptModel
} from '#core/ai/providers/chatgpt/chatgpt-catalog.service';
import { ChatGptSession } from '#core/ai/providers/chatgpt/chatgpt-session.service';
import { STUDY_OPTIONS } from '#core/config/config.tokens';
import type { StudyOptions } from '#core/config/config.tokens';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import { StudyError } from '../api/errors.ts';
import { AuthService } from '../auth/auth.service.ts';
import { saveModelTierSchema } from './dto/save-model-tier.dto.ts';
import type { SaveModelTierInput } from './dto/save-model-tier.dto.ts';
import {
  isInferenceKeyProvider,
  llmSettingsSchema,
  LlmProvider,
  modelTiers
} from './entities/llm-settings.entity.ts';
import type { LlmSettings, ModelSelection, ModelTier } from './entities/llm-settings.entity.ts';
import type {
  ModelCatalogRefresh,
  ModelCatalogView,
  ModelSuggestions,
  ModelUpdate
} from './entities/model-update.entity.ts';
import * as featureErrors from './errors.ts';
import { ModelSelectionService } from './model-selection.service.ts';
import type { ModelCatalog } from './model-selection.service.types.ts';
import type { CatalogRefresh } from './model-settings.service.types.ts';
import { SettingsRepository } from './settings.repository.ts';
import type {
  CatalogIdentities,
  CatalogIdentity,
  CatalogSnapshot
} from './settings.repository.types.ts';
import type { Saved } from './settings.service.types.ts';
import { ApiKeyCatalogStrategy } from './strategies/api-key-catalog.strategy.ts';
import type { ProviderCatalog } from './strategies/api-key-catalog.strategy.ts';
import { parseSetting } from './support/settings-input.ts';

function sameNotice(a: ModelUpdate, b: ModelUpdate) {
  return (
    a.tier === b.tier &&
    a.provider === b.provider &&
    a.previousModel === b.previousModel &&
    a.model === b.model
  );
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

const unavailableCatalog = new FallbackPolicy(() => undefined, {
  name: 'model-catalog-unavailable',
  handleIf: (error) => error instanceof StudyError
});

/** Resolves model selections and maintains provider catalogs and upgrade offers. */
@Injectable()
export class ModelSettingsService {
  private readonly logger = new Logger(ModelSettingsService.name);
  private readonly refreshQueue = new BulkheadPolicy({
    name: 'model-catalog-refresh',
    maxConcurrent: 1,
    maxQueue: Infinity
  });

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SettingsRepository,
    private readonly auth: AuthService,
    private readonly session: ChatGptSession,
    private readonly chatCatalog: ChatGptCatalog,
    private readonly apiCatalog: ApiKeyCatalogStrategy,
    private readonly selection: ModelSelectionService,
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions
  ) {}

  saveModelTier(input: SaveModelTierInput): Promise<Saved> {
    const { tier, setup } = parseSetting(saveModelTierSchema, input, 'Invalid model selection');

    return this.withAccount((account) =>
      this.write((tx) => {
        const current = this.savedLlmSettings(tx);

        this.selection.validateChoice(
          setup,
          current[tier],
          this.visibleCatalog(tx, account).catalog
        );
        this.repository.replace(tx, 'llm', {
          ...current,
          [tier]: setup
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
        this.selection.isCurrent(settings, notice) &&
        !dismissed.some((entry) => sameNotice(entry, notice));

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
          recommendations: recommendations.filter((notice) =>
            this.selection.isCurrent(settings, notice)
          )
        };
      })
    );
  }

  /** One refresh at a time; a second request waits for the first rather than racing it. */
  refreshModelCatalog(): Promise<ModelCatalogRefresh> {
    return this.refreshQueue.execute(() => this.refresh());
  }

  applyModelUpdate(input: ModelUpdate): Promise<Saved> {
    return this.updateModel(input, true);
  }

  dismissModelUpdate(input: ModelUpdate): Promise<Saved> {
    return this.updateModel(input, false);
  }

  llmSettings(): LlmSettings {
    return this.database.read((tx) => this.savedLlmSettings(tx));
  }

  saveLlmSettings(input: LlmSettings): Promise<Saved> {
    const value = parseSetting(llmSettingsSchema, input, 'Invalid settings');

    return this.withAccount((account) =>
      this.write((tx) => {
        const catalog = this.visibleCatalog(tx, account).catalog;
        const current = this.savedLlmSettings(tx);

        for (const tier of modelTiers)
          this.selection.validateChoice(value[tier], current[tier], catalog);

        this.repository.replace(tx, 'llm', value);
      })
    );
  }

  /** The configured model for a tier; a choice that becomes unavailable is a `config` error. */
  model(tier: ModelTier, requiredProvider?: LlmProvider): ModelSelection {
    try {
      const selection = this.selection.select(this.llmSettings(), tier, requiredProvider);

      if (typeof selection.provider === 'string') this.auth.requireProvider(selection.provider);

      if (!selection.modelId)
        throw featureErrors.invalidConfiguration('Select a model in settings');

      return { ...selection, modelId: selection.modelId };
    } catch (error) {
      throw error instanceof StudyError && error.kind !== 'invalid_input'
        ? error
        : featureErrors.invalidConfiguration('Invalid configured model', { cause: error });
    }
  }

  selectedKey(tier: ModelTier) {
    const { provider, model } = this.llmSettings()[tier];

    if (!isInferenceKeyProvider(provider)) return undefined;

    if (typeof model !== 'string')
      throw featureErrors.invalidConfiguration('Select a model in settings');

    return { provider, model, key: this.auth.apiKey(provider) };
  }

  modelFor(tier: ModelTier): Promise<string | undefined> {
    return Promise.resolve(
      this.selection.select(this.llmSettings(), tier, LlmProvider.CHAT_GPT).modelId
    );
  }

  private write(run: (tx: Transaction) => void): Saved {
    this.database.transaction(['settings'], run);

    return {};
  }

  private savedLlmSettings(tx: Transaction): LlmSettings {
    return this.selection.restore(this.repository.preference(tx, 'llm'));
  }

  private visibleCatalog(tx: Transaction, account: string | null): CatalogSnapshot {
    return accountCatalog(this.repository.catalogSnapshot(tx), account);
  }

  private async withAccount<T>(run: (account: string | null) => T): Promise<T> {
    return run((await this.session.accountKey()) ?? null);
  }

  private updateModel(notice: ModelUpdate, apply: boolean): Promise<Saved> {
    return this.withAccount((account) =>
      this.write((tx) => {
        const stored = this.repository.catalogSnapshot(tx);
        const snapshot = accountCatalog(stored, account);
        const settings = this.savedLlmSettings(tx);
        const current = this.selection.select(settings, notice.tier);

        if (apply && current.provider === notice.provider && current.modelId === notice.model)
          return;

        if (
          !snapshot.recommendations.some((entry) => sameNotice(entry, notice)) ||
          !this.selection.isCurrent(settings, notice) ||
          snapshot.dismissed.some((entry) => sameNotice(entry, notice)) ||
          !snapshot.catalog[String(notice.provider)]?.includes(notice.model)
        ) {
          if (apply) throw featureErrors.invalidInput('Model recommendation has changed');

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
    const { api, chat } = await this.fetchCatalogs(startedAccount);
    const currentAccount = (await this.session.accountKey()) ?? null;
    const providers = api ?? [];
    const catalogs = new Map<string, ProviderCatalog>(providers);
    const matchingChat = chat && currentAccount === startedAccount ? chat : undefined;

    if (matchingChat)
      catalogs.set(String(LlmProvider.CHAT_GPT), {
        models: matchingChat,
        identities: [],
        recommend: (id) => recommendChatGptModel(matchingChat, id)
      });

    this.recordCatalogs(catalogs, providers, currentAccount);

    return { apiAvailable: !!api, chatAvailable: !currentAccount || !!matchingChat };
  }

  private async fetchCatalogs(startedAccount: string | null) {
    const [api, chat] = await Promise.all([
      unavailableCatalog.execute<readonly (readonly [string, ProviderCatalog])[] | undefined>(() =>
        this.apiCatalog.catalogs(this.auth.providerIds())
      ),
      startedAccount
        ? unavailableCatalog.execute<readonly string[] | undefined>(() => this.chatCatalog.models())
        : undefined
    ]);

    if (!api || (startedAccount && !chat)) this.logger.warn('model.update.record.failure');

    return { api, chat };
  }

  private recordCatalogs(
    catalogs: ReadonlyMap<string, ProviderCatalog>,
    providers: readonly (readonly [string, ProviderCatalog])[],
    currentAccount: string | null
  ): void {
    this.write((tx) =>
      this.saveRefresh(tx, {
        catalog: Object.fromEntries(
          [...catalogs].map(([id, catalog]) => [id, [...catalog.models]])
        ),
        recommendations: this.catalogRecommendations(
          this.savedLlmSettings(tx),
          catalogs,
          this.repository.catalogSnapshot(tx).identities ?? {}
        ),
        suggestions: Object.fromEntries(
          providers.map(([provider, catalog]) => [provider, tierDefaults(catalog)])
        ),
        identities: Object.fromEntries(
          providers.map(([provider, catalog]) => [provider, [...catalog.identities]])
        ),
        chatAccount: currentAccount
      })
    );
  }

  /** Offers for each tier whose selected model its provider's catalog would replace. */
  private catalogRecommendations(
    settings: LlmSettings,
    catalogs: ReadonlyMap<string, ProviderCatalog>,
    previous: CatalogIdentities
  ): ModelUpdate[] {
    return modelTiers.flatMap((tier) => {
      const { provider, modelId } = this.selection.select(settings, tier);
      const model = catalogs.get(String(provider))?.recommend(modelId, tier, previous[provider]);

      return model && model !== modelId
        ? [{ tier, provider, model, ...(modelId === undefined ? {} : { previousModel: modelId }) }]
        : [];
    });
  }

  /** Offers for a provider's new default model, once its catalog has been seen before. */
  private newlySuggested(
    settings: LlmSettings,
    previous: ModelCatalog,
    suggestions: ModelSuggestions
  ) {
    return modelTiers.flatMap((tier) => {
      const { provider, modelId } = this.selection.select(settings, tier);
      const known = previous[String(provider)];
      const model = suggestions[String(provider)]?.[tier];

      return known?.length && model && modelId && !known.includes(model) && model !== modelId
        ? [{ tier, provider, model, previousModel: modelId }]
        : [];
    });
  }

  /** Keeps the identity of each selected model a provider stopped listing. */
  private retainSelectedIdentities(
    settings: LlmSettings,
    previous: CatalogIdentities,
    incoming: CatalogIdentities
  ) {
    const merged: Record<string, CatalogIdentity[]> = { ...previous, ...incoming };

    for (const tier of modelTiers) {
      const { provider, modelId } = this.selection.select(settings, tier);
      const key = String(provider);
      const current = merged[key];

      if (!modelId || !current || current.some(({ id }) => id === modelId)) continue;

      const kept = previous[key]?.find(({ id }) => id === modelId);

      if (kept) merged[key] = [...current, kept];
    }

    return merged;
  }

  /** Merges a refresh into the snapshot, keeping offers the new catalog does not contradict. */
  private saveRefresh(tx: Transaction, refresh: CatalogRefresh): void {
    const stored = this.repository.catalogSnapshot(tx);
    const previous = accountCatalog(stored, refresh.chatAccount);
    const settings = this.savedLlmSettings(tx);
    const candidates = [
      ...refresh.recommendations,
      ...this.newlySuggested(settings, previous.catalog, refresh.suggestions).filter(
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
            this.selection.isCurrent(settings, entry) &&
            !candidates.some(({ tier }) => tier === entry.tier) &&
            (refresh.catalog[String(entry.provider)]?.includes(entry.model) ?? true)
        ),
        ...candidates
      ],
      dismissed: previous.dismissed,
      identities: this.retainSelectedIdentities(
        settings,
        previous.identities ?? {},
        refresh.identities
      ),
      suggestions: { ...previous.suggestions, ...refresh.suggestions }
    };

    if (JSON.stringify(stored) !== JSON.stringify(next))
      this.repository.saveCatalogSnapshot(tx, next);
  }
}
