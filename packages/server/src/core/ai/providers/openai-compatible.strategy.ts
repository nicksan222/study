import { z } from 'zod';

import type { Fetch } from '#core/http';

import { entries, readListing, releaseDate } from './model-listing.ts';
import type {
  ListedModel,
  ListingAccess,
  ModelAccess,
  ModelStrategy
} from './model-strategy.types.ts';

/** The AI SDK types `fetch` with Bun's extra members, which it never calls. */
export const sdkFetch = (request: Fetch) => request as typeof globalThis.fetch;

/** The listing fields OpenAI-compatible services share. */
export const compatibleModel = z.object({ id: z.string(), created: z.number().nullish() });

/**
 * A provider that speaks the OpenAI protocol. `Entry` is its own listing entry, for providers
 * that describe their models in more detail than the protocol asks.
 */
export abstract class OpenAiCompatibleStrategy<
  Entry extends z.infer<typeof compatibleModel> = z.infer<typeof compatibleModel>
> implements ModelStrategy {
  protected abstract readonly name: string;
  protected abstract readonly baseURL: string;
  protected abstract readonly entry: z.ZodType<Entry>;

  async availableModels(access: ListingAccess): Promise<readonly ListedModel[]> {
    const list = entries(this.entry);
    const listing = await readListing(
      `${this.baseURL}/models`,
      { authorization: `Bearer ${access.key}` },
      z.union([z.object({ data: list }).transform(({ data }) => data), list]),
      access
    );

    return listing.flatMap((entry) => this.describe(entry) ?? []);
  }

  async languageModel(model: string, access: ModelAccess) {
    const { createOpenAI } = await import('@ai-sdk/openai');

    return createOpenAI({
      name: this.name,
      baseURL: this.baseURL,
      apiKey: access.key,
      fetch: sdkFetch(access.request)
    }).chat(model);
  }

  /** The model an entry offers, or undefined when Study cannot use it. */
  protected describe(entry: Entry): ListedModel | undefined {
    return { id: entry.id, released: releaseDate(entry.created) };
  }
}
