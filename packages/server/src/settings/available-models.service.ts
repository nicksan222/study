import { Injectable, Logger } from '@nestjs/common';

import { StudyError } from '#api/errors';
import { AuthService } from '#auth';
import {
  ChatGptCatalog,
  hasUsableModelGrant,
  ModelPolicyService,
  modelProviders,
  modelStrategies
} from '#core/ai';
import type { ListedModel } from '#core/ai';
import { Clock } from '#core/clock';
import { HttpFetch } from '#core/http';

import type { CachedListing, StrategyProvider } from './available-models.service.types.ts';
import type { AvailableModelsQuery } from './dto/query-available-models.dto.ts';
import type { AvailableModel, AvailableModels } from './entities/available-model.entity.ts';
import { isAccountProvider, isInferenceKeyProvider } from './entities/llm-settings.entity.ts';
import * as featureErrors from './errors.ts';
import { ApiKeyCatalogStrategy } from './strategies/api-key-catalog.strategy.ts';
import type { ModelDetails } from './strategies/api-key-catalog.strategy.ts';

const ttlMs = 5 * 60_000;

const listingTimeoutMs = 15_000;

const maxDescription = 300;

/** Kinds of model named by their id when neither the provider nor the catalog describes them. */
const otherWork =
  /embed|whisper|tts|rerank|moderation|guard|image|imagen|veo|dall-e|transcribe|speech|audio|ocr|lyria|nano-banana/i;

function unsuitable({ id }: ListedModel, details: ModelDetails | undefined): boolean {
  return details ? !details.suitable : otherWork.test(id);
}

/** Providers describe models in Markdown; the interface shows one plain line. */
function shorten(text: string | undefined): string | undefined {
  const line = text
    ?.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!line) return undefined;

  return line.length > maxDescription ? `${line.slice(0, maxDescription - 1).trimEnd()}…` : line;
}

function describe(model: ListedModel, details: ModelDetails | undefined): AvailableModel {
  const { id } = model;

  return {
    id,
    name: model.name ?? details?.name ?? id.slice(id.lastIndexOf('/') + 1),
    description: shorten(model.description),
    released: model.released ?? details?.released,
    price: model.price ?? details?.price
  };
}

/** The account's fixed model stays choosable when the listing names only another variant of it. */
function withDefault(models: readonly AvailableModel[], id: string): AvailableModel[] {
  if (models.some((model) => model.id === id)) return [...models];

  const base = id.slice(0, id.lastIndexOf(':'));
  const sibling = models.find((model) => model.id === base || model.id.startsWith(`${base}:`));

  return [{ id, name: sibling?.name ?? base.slice(base.lastIndexOf('/') + 1) }, ...models];
}

/** The models each connected provider offers its key or account right now. */
@Injectable()
export class AvailableModelsService {
  private readonly logger = new Logger(AvailableModelsService.name);
  private readonly listings = new Map<StrategyProvider, CachedListing>();

  constructor(
    private readonly auth: AuthService,
    private readonly chatCatalog: ChatGptCatalog,
    private readonly apiCatalog: ApiKeyCatalogStrategy,
    private readonly policy: ModelPolicyService,
    private readonly http: HttpFetch,
    private readonly clock: Clock
  ) {}

  async availableModels({ provider }: AvailableModelsQuery): Promise<AvailableModels> {
    const [listed, details] = await Promise.all([this.listed(provider), this.details(provider)]);
    const models = listed.flatMap((model) => {
      const known = details.get(model.id);

      return this.policy.allows(model.id, model.name, known?.name) && !unsuitable(model, known)
        ? [describe(model, known)]
        : [];
    });

    if (!isAccountProvider(provider)) return { models };

    const defaultModel = modelProviders[provider].model;

    return { models: withDefault(models, defaultModel), defaultModel };
  }

  private listed(provider: AvailableModelsQuery['provider']): Promise<readonly ListedModel[]> {
    if (provider === 1) return this.chatCatalog.availableModels();

    if (isAccountProvider(provider) || isInferenceKeyProvider(provider))
      return this.fromStrategy(provider);

    throw featureErrors.invalidInput('Unknown AI provider');
  }

  /** One request per credential at a time; a failed one is not remembered. */
  private async fromStrategy(provider: StrategyProvider): Promise<readonly ListedModel[]> {
    const key = await this.credential(provider);
    const cached = this.listings.get(provider);

    if (cached?.key === key && this.clock.now() < cached.expiresAt) return cached.models;

    const listing: CachedListing = {
      key,
      expiresAt: this.clock.now() + ttlMs,
      models: modelStrategies[provider].availableModels({
        key,
        request: this.http.fetch,
        signal: AbortSignal.timeout(listingTimeoutMs)
      })
    };

    this.listings.set(provider, listing);

    try {
      return await listing.models;
    } catch (error) {
      if (this.listings.get(provider) === listing) this.listings.delete(provider);

      throw error;
    }
  }

  private async credential(provider: StrategyProvider): Promise<string> {
    if (isInferenceKeyProvider(provider)) return this.auth.apiKey(provider);

    const account = await this.auth.account();

    if (account?.modelGrant?.provider !== provider || !hasUsableModelGrant(account))
      throw featureErrors.providerSignInRequired();

    return account.modelGrant.accessToken;
  }

  /** The public catalog only adds to a listing, so its absence never hides one. */
  private async details(
    provider: AvailableModelsQuery['provider']
  ): Promise<ReadonlyMap<string, ModelDetails>> {
    try {
      return await this.apiCatalog.details(String(provider));
    } catch (error) {
      if (!(error instanceof StudyError)) throw error;

      this.logger.warn('model.details.unavailable');

      return new Map();
    }
  }
}
