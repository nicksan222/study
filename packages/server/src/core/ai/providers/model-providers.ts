import { StudyError } from '#api/errors';
import type { Fetch } from '#core/http';
import type { ModelTier } from '#settings/api';

import type { AiCredentials, AiPreferences } from '../ai.tokens.ts';
import type { ModelPolicyService } from '../model-policy.service.ts';
import { huggingFaceProvider } from './huggingface/huggingface.ts';
import { modelStrategies } from './model-strategies.ts';
import { openrouterProvider } from './openrouter/openrouter.ts';

export const modelProviders = {
  huggingface: huggingFaceProvider,
  'openrouter-signin': openrouterProvider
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

  return modelStrategies[selected.provider].languageModel(selected.model, {
    key: selected.key,
    request: authorizedFetch
  });
}

interface SignedInAccess {
  readonly credentials: AiCredentials;
  readonly preferences: AiPreferences;
  readonly policy: Pick<ModelPolicyService, 'require'>;
  readonly request: Fetch;
  readonly now: () => number;
}

/** Bind each model call to the account that authorized it. */
export async function signedInModel(
  tier: ModelTier | undefined,
  { credentials, preferences, policy, request, now }: SignedInAccess
) {
  const account = (await credentials.account())?.modelGrant;

  if (!account) return undefined;

  const chosen = tier && (await preferences.accountModel(tier, account.provider));

  if (chosen) policy.require(chosen);

  const model = chosen ?? modelProviders[account.provider].model;
  const authorizedFetch: Fetch = async (input, init) => {
    const current = (await credentials.account())?.modelGrant;

    if (
      current?.accessToken !== account.accessToken ||
      (current.expiresAt !== null && current.expiresAt <= now())
    )
      throw new StudyError('auth', 'Sign in to the model provider again');

    return request(input, { ...init, redirect: 'error' });
  };

  return modelStrategies[account.provider].languageModel(model, {
    key: account.accessToken,
    request: authorizedFetch
  });
}
