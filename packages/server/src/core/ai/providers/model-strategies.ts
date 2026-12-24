import type { InferenceKeyProvider } from '#settings/api';

import type { ChatGptAccount } from '../ai.tokens.ts';
import { AlibabaStrategy } from './alibaba/alibaba.strategy.ts';
import { AnthropicStrategy } from './anthropic/anthropic.strategy.ts';
import { CerebrasStrategy } from './cerebras/cerebras.strategy.ts';
import { DeepSeekStrategy } from './deepseek/deepseek.strategy.ts';
import { FireworksStrategy } from './fireworks/fireworks.strategy.ts';
import { GoogleStrategy } from './google/google.strategy.ts';
import { GroqStrategy } from './groq/groq.strategy.ts';
import { HuggingFaceStrategy } from './huggingface/huggingface.strategy.ts';
import { MistralStrategy } from './mistral/mistral.strategy.ts';
import type { ModelStrategy } from './model-strategy.types.ts';
import { NvidiaStrategy } from './nvidia/nvidia.strategy.ts';
import { OpenRouterStrategy } from './openrouter/openrouter.strategy.ts';
import { TogetherStrategy } from './together/together.strategy.ts';
import { XaiStrategy } from './xai/xai.strategy.ts';

type GrantProvider = NonNullable<ChatGptAccount['modelGrant']>['provider'];

/** Every provider reached with a key or a sign-in token; ChatGPT has its own session. */
export const modelStrategies: Readonly<
  Record<InferenceKeyProvider | GrantProvider, ModelStrategy>
> = {
  anthropic: new AnthropicStrategy(),
  google: new GoogleStrategy(),
  openrouter: new OpenRouterStrategy('openrouter'),
  deepseek: new DeepSeekStrategy(),
  mistral: new MistralStrategy(),
  groq: new GroqStrategy(),
  xai: new XaiStrategy(),
  together: new TogetherStrategy(),
  fireworks: new FireworksStrategy(),
  cerebras: new CerebrasStrategy(),
  nvidia: new NvidiaStrategy(),
  alibaba: new AlibabaStrategy(),
  huggingface: new HuggingFaceStrategy(),
  'openrouter-signin': new OpenRouterStrategy('openrouter-signin')
};
