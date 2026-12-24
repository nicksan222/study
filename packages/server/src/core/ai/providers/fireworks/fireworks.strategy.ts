import { z } from 'zod';

import { entries, readListing, readPages } from '../model-listing.ts';
import type { ListedModel, ListingAccess } from '../model-strategy.types.ts';
import { compatibleModel, OpenAiCompatibleStrategy } from '../openai-compatible.strategy.ts';

const listingSchema = z.object({
  models: entries(
    z.object({
      name: z.string(),
      displayName: z.string().optional(),
      description: z.string().optional(),
      createTime: z.string().optional(),
      supportsTools: z.boolean().optional()
    })
  ).default([]),
  nextPageToken: z.string().optional()
});

export class FireworksStrategy extends OpenAiCompatibleStrategy {
  protected readonly name = 'fireworks';
  protected readonly baseURL = 'https://api.fireworks.ai/inference/v1';
  protected readonly entry = compatibleModel;

  /** The account API names the serverless models, which need no deployment of the user's own. */
  override availableModels(access: ListingAccess): Promise<readonly ListedModel[]> {
    return readPages(async (token) => {
      const query = new URLSearchParams({
        filter: 'supports_serverless=true',
        pageSize: '200',
        ...(token ? { pageToken: token } : {})
      });
      const page = await readListing(
        `https://api.fireworks.ai/v1/accounts/fireworks/models?${query}`,
        { authorization: `Bearer ${access.key}` },
        listingSchema,
        access
      );

      return {
        items: page.models
          .filter((model) => model.supportsTools)
          .map(({ name, displayName, description, createTime }) => ({
            id: name,
            name: displayName,
            description,
            released: createTime?.slice(0, 10)
          })),
        next: page.nextPageToken || undefined
      };
    });
  }
}
