import { z } from 'zod';

import { allDependencies, mutation, query } from '#api/protocol';

import { apiKeyInputSchema } from './dto/save-api-key.dto.ts';
import {
  cancelSignInInputSchema,
  finishSignInInputSchema,
  receiveSignInCallbackInputSchema,
  startSignInInputSchema
} from './dto/sign-in.dto.ts';
import { aiProviderSchema } from './entities/ai-provider.entity.ts';
import { signInAttemptSchema, signInStatusSchema } from './entities/sign-in.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'external' } as const;

const writes = { changes: ['auth'] } as const;

const external = { changes: 'external' } as const;

export const authContract = {
  providers: query(z.object({}), z.array(aiProviderSchema), reads),
  saveApiKey: mutation(apiKeyInputSchema, z.void(), writes),
  status: query(z.object({}), signInStatusSchema, reads),
  startSignIn: mutation(startSignInInputSchema, signInAttemptSchema, external),
  receiveSignInCallback: mutation(receiveSignInCallbackInputSchema, z.boolean(), external),
  finishSignIn: mutation(finishSignInInputSchema, signInStatusSchema, writes),
  cancelSignIn: mutation(cancelSignInInputSchema, z.boolean(), external),
  signOut: mutation(z.object({}), z.void(), writes)
};
