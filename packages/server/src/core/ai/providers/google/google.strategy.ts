import { z } from 'zod';

import { entries, readListing, readPages } from '../model-listing.ts';
import type { ListingAccess, ModelAccess, ModelStrategy } from '../model-strategy.types.ts';
import { sdkFetch } from '../openai-compatible.strategy.ts';

const baseURL = 'https://generativelanguage.googleapis.com/v1beta';

const listingSchema = z.object({
  models: entries(
    z.object({
      name: z.string(),
      displayName: z.string().optional(),
      description: z.string().optional(),
      supportedGenerationMethods: z.array(z.string()).default([])
    })
  ).default([]),
  nextPageToken: z.string().optional()
});

export class GoogleStrategy implements ModelStrategy {
  availableModels(access: ListingAccess) {
    return readPages(async (token) => {
      const query = new URLSearchParams({
        pageSize: '1000',
        ...(token ? { pageToken: token } : {})
      });
      const page = await readListing(
        `${baseURL}/models?${query}`,
        { 'x-goog-api-key': access.key },
        listingSchema,
        access
      );

      return {
        items: page.models
          .filter((model) => model.supportedGenerationMethods.includes('generateContent'))
          .map(({ name, displayName, description }) => ({
            id: name.replace(/^models\//, ''),
            name: displayName,
            description
          })),
        next: page.nextPageToken
      };
    });
  }

  async languageModel(model: string, access: ModelAccess) {
    const { createGoogleGenerativeAI } = await import('@ai-sdk/google');

    return createGoogleGenerativeAI({
      name: 'google',
      baseURL,
      apiKey: access.key,
      fetch: sdkFetch(access.request)
    }).languageModel(model);
  }
}
