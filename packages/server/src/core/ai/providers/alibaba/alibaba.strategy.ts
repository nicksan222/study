import { compatibleModel, OpenAiCompatibleStrategy } from '../openai-compatible.strategy.ts';

export class AlibabaStrategy extends OpenAiCompatibleStrategy {
  protected readonly name = 'alibaba';
  protected readonly baseURL = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
  protected readonly entry = compatibleModel;
}
