import { z } from 'zod';

import type { ListedModel, ModelAccess } from '../model-strategy.types.ts';
import {
  compatibleModel,
  OpenAiCompatibleStrategy,
  sdkFetch
} from '../openai-compatible.strategy.ts';

const mistralModel = compatibleModel.extend({
  description: z.string().nullish(),
  capabilities: z
    .object({ completion_chat: z.boolean().optional(), function_calling: z.boolean().optional() })
    .nullish()
});

export class MistralStrategy extends OpenAiCompatibleStrategy<z.infer<typeof mistralModel>> {
  protected readonly name = 'mistral';
  protected readonly baseURL = 'https://api.mistral.ai/v1';
  protected readonly entry = mistralModel;

  override async languageModel(model: string, access: ModelAccess) {
    const { createMistral } = await import('@ai-sdk/mistral');

    return createMistral({
      baseURL: this.baseURL,
      apiKey: access.key,
      fetch: sdkFetch(access.request)
    }).chat(model);
  }

  /** `created` is the time of the request here, so it is not a release date. */
  protected override describe({
    id,
    description,
    capabilities
  }: z.infer<typeof mistralModel>): ListedModel | undefined {
    return capabilities?.completion_chat === false || capabilities?.function_calling === false
      ? undefined
      : { id, description: description ?? undefined };
  }
}
