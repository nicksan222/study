import type { ModelAccess } from '../model-strategy.types.ts';
import {
  compatibleModel,
  OpenAiCompatibleStrategy,
  sdkFetch
} from '../openai-compatible.strategy.ts';

export class DeepSeekStrategy extends OpenAiCompatibleStrategy {
  protected readonly name = 'deepseek';
  protected readonly baseURL = 'https://api.deepseek.com';
  protected readonly entry = compatibleModel;

  override async languageModel(model: string, access: ModelAccess) {
    const { createDeepSeek } = await import('@ai-sdk/deepseek');

    return createDeepSeek({
      baseURL: this.baseURL,
      apiKey: access.key,
      fetch: sdkFetch(access.request)
    }).chat(model);
  }
}
