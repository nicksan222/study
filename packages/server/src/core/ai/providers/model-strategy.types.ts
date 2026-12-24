import type { LanguageModel } from 'ai';

import type { Fetch } from '#core/http';

/** The credential a strategy acts for; `request` is the only way it reaches the network. */
export interface ModelAccess {
  readonly key: string;
  readonly request: Fetch;
}

export interface ListingAccess extends ModelAccess {
  readonly signal: AbortSignal;
}

/** One model as its provider describes it; only the id is certain. */
export interface ListedModel {
  readonly id: string;
  readonly name?: string | undefined;
  readonly description?: string | undefined;
  /** ISO calendar date. */
  readonly released?: string | undefined;
  /** US dollars per million tokens. */
  readonly price?: { readonly input: number; readonly output: number } | undefined;
}

/** How one provider lists the models a credential may use, and runs one of them. */
export interface ModelStrategy {
  availableModels(access: ListingAccess): Promise<readonly ListedModel[]>;
  languageModel(model: string, access: ModelAccess): Promise<LanguageModel>;
}
