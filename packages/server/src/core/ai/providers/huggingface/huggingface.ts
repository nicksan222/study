import { z } from 'zod';

import { StudyError } from '../../../../api/errors.ts';
import { readBounded } from '../chatgpt/bounded-read.ts';
import type { GrantExchange, AuthorizationRequest } from '../model-provider.types.ts';

const huggingFaceClient = 'https://nicksan222.github.io/study/oauth-client.json';

const huggingFaceModel = 'Qwen/Qwen4-35B-A3B:venice';

const huggingFaceScopes = 'openid profile inference-api';

export const huggingFaceProvider = {
  baseURL: 'https://router.huggingface.co/v1',
  model: huggingFaceModel,
  authorize({ redirect, state, challenge }: AuthorizationRequest) {
    const url = new URL('https://huggingface.co/oauth/authorize');

    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: huggingFaceClient,
      redirect_uri: redirect,
      scope: huggingFaceScopes,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    }).toString();

    return url.href;
  },
  exchange: exchangeHuggingFace
};

async function exchangeHuggingFace({
  request,
  code,
  redirect,
  verifier,
  signal,
  now
}: GrantExchange) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: huggingFaceClient,
    code,
    redirect_uri: redirect,
    code_verifier: verifier
  });
  const response = await request('https://huggingface.co/oauth/token', {
    method: 'POST',
    body,
    signal,
    redirect: 'error'
  });

  if (!response.ok) throw new StudyError('auth', 'Hugging Face token exchange failed');

  const tokens = z
    .object({
      access_token: z.string().min(1),
      expires_in: z.number().positive(),
      scope: z.string().optional()
    })
    .parse(JSON.parse(new TextDecoder().decode(await readBounded(response, 65536))));

  if (tokens.scope && !tokens.scope.split(/\s+/).includes('inference-api'))
    throw new StudyError('auth', 'Hugging Face inference access was declined');

  const user = await request('https://huggingface.co/oauth/userinfo', {
    headers: { authorization: `Bearer ${tokens.access_token}` },
    signal,
    redirect: 'error'
  });

  if (!user.ok) throw new StudyError('auth', 'Hugging Face profile unavailable');

  const profile = z
    .object({ sub: z.string().min(1), preferred_username: z.string().optional() })
    .parse(JSON.parse(new TextDecoder().decode(await readBounded(user, 65536))));

  return {
    account: {
      subject: profile.sub,
      clientId: huggingFaceClient,
      refreshToken: null,
      sharing: true,
      modelGrant: {
        provider: 'huggingface' as const,
        accessToken: tokens.access_token,
        expiresAt: now + tokens.expires_in * 1000,
        username: profile.preferred_username
      }
    },
    accessToken: tokens.access_token,
    expiresIn: tokens.expires_in
  };
}
