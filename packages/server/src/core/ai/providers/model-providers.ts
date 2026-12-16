import { StudyError } from '../../../api/errors.ts';
import type {
  InferenceKeyProvider,
  ModelTier
} from '../../../settings/entities/llm-settings.entity.ts';
import type { Fetch } from '../../http/http-fetch.service.ts';
import type { AiCredentials, AiPreferences } from '../ai.tokens.ts';
import type { ModelPolicyService } from '../model-policy.service.ts';
import { huggingFaceProvider } from './huggingface/huggingface.ts';
import { openrouterProvider } from './openrouter/openrouter.ts';

export const modelProviders = {
  huggingface: huggingFaceProvider,
  'openrouter-signin': openrouterProvider
};

const keyEndpoints: Record<InferenceKeyProvider, string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1',
  alibaba: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'
};

export async function tierKeyModel(
  tier: ModelTier,
  preferences: AiPreferences,
  request: Fetch,
  policy: Pick<ModelPolicyService, 'require'>
) {
  const selected = await preferences.selectedKey(tier);

  if (!selected) return undefined;

  policy.require(selected.model);
  const { createOpenAI } = await import('@ai-sdk/openai');
  const authorizedFetch: Fetch = async (input, init) => {
    const current = await preferences.selectedKey(tier);

    if (
      current?.provider !== selected.provider ||
      current.key !== selected.key ||
      current.model !== selected.model
    )
      throw new StudyError('auth', 'Model credentials or selection changed');

    return request(input, { ...init, redirect: 'error' });
  };

  return createOpenAI({
    name: selected.provider,
    baseURL: keyEndpoints[selected.provider],
    apiKey: selected.key,
    fetch: authorizedFetch as typeof globalThis.fetch
  }).chat(selected.model);
}

/** Bind each model call to the account that authorized it. */
export async function signedInModel(credentials: AiCredentials, request: Fetch, now: () => number) {
  const account = (await credentials.account())?.modelGrant;

  if (!account) return undefined;

  const provider = modelProviders[account.provider];
  const { createOpenAI } = await import('@ai-sdk/openai');
  const authorizedFetch: Fetch = async (input, init) => {
    const current = (await credentials.account())?.modelGrant;

    if (
      current?.accessToken !== account.accessToken ||
      (current.expiresAt !== null && current.expiresAt <= now())
    )
      throw new StudyError('auth', 'Sign in to the model provider again');

    return request(input, { ...init, redirect: 'error' });
  };

  return createOpenAI({
    name: account.provider,
    baseURL: provider.baseURL,
    apiKey: account.accessToken,
    fetch: authorizedFetch as typeof globalThis.fetch
  }).chat(provider.model);
}
