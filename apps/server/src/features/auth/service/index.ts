/** @file Registers Auth operations and acquires their shared layer resources. */

import { defineService, useStore } from '@study/server';

import { ApiKeyStore, AuthGenerationStore } from '#server/features/auth/store/index';

import { apiKey } from './api-key.ts';
import { cancelSignIn } from './cancel-sign-in.ts';
import { finishSignIn } from './finish-sign-in.ts';
import { prepareShutdown } from './prepare-shutdown.ts';
import { providers } from './providers.ts';
import { publicAccount } from './public-account.ts';
import { receiveSignInCallback } from './receive-sign-in-callback.ts';
import { rotateRefreshToken } from './rotate-refresh-token.ts';
import { saveApiKey } from './save-api-key.ts';
import { makeAuthSession } from './session.ts';
import { signOut } from './sign-out.ts';
import { startSignIn } from './start-sign-in.ts';
import { status } from './status.ts';

export const Auth = defineService('study/Auth', function* () {
  const generation = yield* useStore(AuthGenerationStore);
  const auth = yield* makeAuthSession();
  const keys = yield* useStore(ApiKeyStore);

  return {
    prepareShutdown: () => prepareShutdown(auth.state),
    credentialGeneration: () => generation.credentialGeneration(undefined),
    status: status(auth.read),
    publicAccount: publicAccount(auth.read),
    startSignIn: startSignIn(auth),
    receiveSignInCallback: receiveSignInCallback(auth.state),
    finishSignIn: finishSignIn(auth),
    cancelSignIn: cancelSignIn(auth.state),
    signOut: signOut(auth),
    rotateRefreshToken,
    providers: providers(keys.apiKeys),
    apiKey: apiKey(keys.apiKeys),
    saveApiKey
  };
});
