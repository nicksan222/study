import { compatibleModel, OpenAiCompatibleStrategy } from '../openai-compatible.strategy.ts';

export class NvidiaStrategy extends OpenAiCompatibleStrategy {
  protected readonly name = 'nvidia';
  protected readonly baseURL = 'https://integrate.api.nvidia.com/v1';
  protected readonly entry = compatibleModel;
}
