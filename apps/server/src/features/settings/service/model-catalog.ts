/** @file Compares saved model choices against a fresh provider catalog. */
import { LlmProvider, modelTiers } from '@study/contracts';
import type {
  LlmSettings,
  ModelTier,
  ModelSuggestions,
  ModelUpdate,
  StudyError
} from '@study/contracts';
import {
  fetchApiKeyCatalog,
  isFailure,
  makeChatGptCatalog,
  recordModelUpdateFailure,
  waitingFor
} from '@study/server';
import type { AuthManager, CatalogIdentities, ChatGptSession, Database } from '@study/server';
import { Effect } from 'effect';

import { selectedModel } from './models.ts';

/** The model a catalog recommends for each tier when nothing is selected yet. */
function tierDefaults(catalog: {
  recommend: (id: string | undefined, tier: ModelTier) => string | undefined;
}) {
  return Object.fromEntries(
    modelTiers.flatMap((tier) => {
      const id = catalog.recommend(undefined, tier);

      return id ? [[tier, id]] : [];
    })
  );
}

/** A provider catalog: its model ids and the model it recommends for a tier. */
type ProviderCatalog = {
  readonly models: readonly string[];
  recommend: (
    id: string | undefined,
    tier: ModelTier,
    previous?: CatalogIdentities[string]
  ) => string | undefined;
};

/** Notices for each tier whose selected model its provider's catalog would replace. */
function modelRecommendations(
  saved: LlmSettings,
  catalogs: ReadonlyMap<1 | string, ProviderCatalog>,
  previous: CatalogIdentities
): ModelUpdate[] {
  return modelTiers.flatMap((tier) => {
    const { provider, modelId } = selectedModel(saved, tier);
    const model = catalogs.get(provider)?.recommend(modelId, tier, previous[String(provider)]);

    return model && model !== modelId
      ? [
          {
            tier,
            provider,
            model,
            ...(modelId === undefined ? {} : { previousModel: modelId })
          }
        ]
      : [];
  });
}

/** The ChatGPT catalog, unless the account changed or the catalog was aborted meanwhile. */
function liveChatCatalog<C extends { readonly signal: AbortSignal }>(
  chat: C | undefined,
  startedAccount: string | null,
  currentAccount: string | null
) {
  return currentAccount !== startedAccount || chat?.signal.aborted ? undefined : chat;
}

/** Resolve with the value, or `undefined` for an expected failure; defects still reject. */
const expected = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ value }),
    (error: unknown) => {
      if (!isFailure(error)) throw error;

      return undefined;
    }
  );

export const makeModelCatalogRefresh = (
  settings: () => Effect.Effect<LlmSettings, StudyError, Database>,
  identities: () => Effect.Effect<CatalogIdentities, StudyError, Database>,
  save: (
    catalog: Readonly<Record<string, readonly string[]>>,
    notices: readonly ModelUpdate[],
    suggestions: ModelSuggestions,
    identities: CatalogIdentities,
    chatAccount: string | null
  ) => Effect.Effect<void, StudyError, Database>
) =>
  Effect.map(
    waitingFor({
      settings,
      identities,
      save,
      apiCatalog: fetchApiKeyCatalog,
      chatCatalog: (manager: AuthManager, request: ChatGptSession['Service']['request']) =>
        Effect.flatten(makeChatGptCatalog(manager, request)),
      recordFailure: recordModelUpdateFailure
    }),
    (waiting) =>
      waiting(async (context, { manager, request }: ChatGptSession['Service']) => {
        const startedAccount = manager.catalogAccount();
        const [api, chat] = await Promise.all([
          expected(context.apiCatalog(request)),
          expected(context.chatCatalog(manager, request))
        ]);
        const providers = api?.value ?? [];

        if (!api) await context.recordFailure();

        if (!chat && startedAccount) await context.recordFailure();

        const catalogs = new Map<1 | string, ProviderCatalog>(providers);

        const saved = await context.settings();
        const previous = await context.identities();

        const currentAccount = manager.catalogAccount();

        const matchingChat = liveChatCatalog(chat?.value, startedAccount, currentAccount);

        if (matchingChat) catalogs.set(LlmProvider.CHAT_GPT, matchingChat);

        const recommendations = modelRecommendations(saved, catalogs, previous);

        const suggestions = Object.fromEntries(
          [...providers].map(([provider, catalog]) => [provider, tierDefaults(catalog)])
        );

        await context.save(
          Object.fromEntries([...catalogs].map(([id, catalog]) => [String(id), catalog.models])),
          recommendations,
          suggestions,
          Object.fromEntries(providers.map(([id, catalog]) => [id, catalog.identities])),
          currentAccount
        );

        return { apiAvailable: !!api, chatAvailable: !currentAccount || !!matchingChat };
      })
  );
