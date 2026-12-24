import { compatibleModel, OpenAiCompatibleStrategy } from '../openai-compatible.strategy.ts';

export class CerebrasStrategy extends OpenAiCompatibleStrategy {
  protected readonly name = 'cerebras';
  protected readonly baseURL = 'https://api.cerebras.ai/v1';
  protected readonly entry = compatibleModel;
}
