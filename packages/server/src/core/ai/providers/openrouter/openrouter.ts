import { z } from 'zod';

import { StudyError } from '../../../../api/errors.ts';
import { readBounded } from '../chatgpt/bounded-read.ts';
import type { AuthorizationRequest, GrantExchange } from '../model-provider.types.ts';

export const openrouterProvider = {
  baseURL: 'https://openrouter.ai/api/v1',
  model: 'meta/muse-ember-1.1:free',
  authorize({ redirect, state, challenge }: AuthorizationRequest) {
    const callback = new URL(redirect);

    callback.searchParams.set('state', state);
    const url = new URL('https://openrouter.ai/auth');

    url.search = new URLSearchParams({
      callback_url: callback.href,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      key_label: 'Study'
    }).toString();

    return url.href;
  },
  async exchange({ request, code, verifier, signal }: GrantExchange) {
    const response = await request('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' })
    });

    if (!response.ok) throw new StudyError('auth', 'OpenRouter authorization failed');

    const grant = z
      .object({ key: z.string().min(1), user_id: z.string().nullish() })
      .parse(JSON.parse(new TextDecoder().decode(await readBounded(response, 65536))));

    return {
      account: {
        subject: grant.user_id ?? crypto.randomUUID(),
        clientId: 'openrouter',
        refreshToken: null,
        sharing: true,
        modelGrant: {
          provider: 'openrouter-signin' as const,
          accessToken: grant.key,
          expiresAt: null
        }
      },
      accessToken: grant.key,
      expiresIn: null
    };
  }
};
