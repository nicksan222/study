import type { ModelAccess } from '../model-strategy.types.ts';
import {
  compatibleModel,
  OpenAiCompatibleStrategy,
  sdkFetch
} from '../openai-compatible.strategy.ts';

export class XaiStrategy extends OpenAiCompatibleStrategy {
  protected readonly name = 'xai';
  protected readonly baseURL = 'https://api.x.ai/v1';
  protected readonly entry = compatibleModel;

  override async languageModel(model: string, access: ModelAccess) {
    const { createXai } = await import('@ai-sdk/xai');

    return createXai({
      baseURL: this.baseURL,
      apiKey: access.key,
      fetch: sdkFetch(access.request)
    }).languageModel(model);
  }
}
