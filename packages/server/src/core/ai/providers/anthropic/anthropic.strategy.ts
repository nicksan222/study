import { z } from 'zod';

import { entries, readListing, readPages } from '../model-listing.ts';
import type { ListingAccess, ModelAccess, ModelStrategy } from '../model-strategy.types.ts';
import { sdkFetch } from '../openai-compatible.strategy.ts';

const baseURL = 'https://api.anthropic.com/v1';

// The web app runs the server in a browser worker, where Anthropic requires this opt-in.
const browserAccess = { 'anthropic-dangerous-direct-browser-access': 'true' };

const listingSchema = z.object({
  data: entries(
    z.object({
      id: z.string(),
      display_name: z.string().optional(),
      created_at: z.string().optional()
    })
  ),
  has_more: z.boolean().optional(),
  last_id: z.string().nullish()
});

export class AnthropicStrategy implements ModelStrategy {
  availableModels(access: ListingAccess) {
    return readPages(async (after) => {
      const query = new URLSearchParams({ limit: '1000', ...(after ? { after_id: after } : {}) });
      const page = await readListing(
        `${baseURL}/models?${query}`,
        { 'x-api-key': access.key, 'anthropic-version': '2023-06-01', ...browserAccess },
        listingSchema,
        access
      );

      return {
        items: page.data.map(({ id, display_name: name, created_at: created }) => ({
          id,
          name,
          released: created?.slice(0, 10)
        })),
        next: page.has_more ? (page.last_id ?? undefined) : undefined
      };
    });
  }

  async languageModel(model: string, access: ModelAccess) {
    const { createAnthropic } = await import('@ai-sdk/anthropic');

    return createAnthropic({
      baseURL,
      apiKey: access.key,
      headers: browserAccess,
      fetch: sdkFetch(access.request)
    }).languageModel(model);
  }
}
