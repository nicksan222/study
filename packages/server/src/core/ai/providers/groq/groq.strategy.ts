import { z } from 'zod';

import { releaseDate } from '../model-listing.ts';
import type { ListedModel, ModelAccess } from '../model-strategy.types.ts';
import {
  compatibleModel,
  OpenAiCompatibleStrategy,
  sdkFetch
} from '../openai-compatible.strategy.ts';

const groqModel = compatibleModel.extend({ active: z.boolean().optional() });

export class GroqStrategy extends OpenAiCompatibleStrategy<z.infer<typeof groqModel>> {
  protected readonly name = 'groq';
  protected readonly baseURL = 'https://api.groq.com/openai/v1';
  protected readonly entry = groqModel;

  override async languageModel(model: string, access: ModelAccess) {
    const { createGroq } = await import('@ai-sdk/groq');

    return createGroq({
      baseURL: this.baseURL,
      apiKey: access.key,
      fetch: sdkFetch(access.request)
    }).languageModel(model);
  }

  protected override describe(entry: z.infer<typeof groqModel>): ListedModel | undefined {
    return entry.active === false
      ? undefined
      : { id: entry.id, released: releaseDate(entry.created) };
  }
}
