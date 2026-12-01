/** @file Owns capabilities within this feature. */

import type { importCapabilityInputSchema, importCapabilitySchema } from '@study/contracts';
import { atomic, ChatGptSession } from '@study/server';
import type { AuthManager, Waiting } from '@study/server';
import { Effect, Option } from 'effect';

import { Settings } from '#server/features/settings/index';
import { decoderPath } from '#server/features/sources/decoders/capability';
import type {
  ConversionContext,
  ConversionInput
} from '#server/features/sources/service/conversion/registry';
import { conversions } from '#server/features/sources/service/conversion/strategies';

/** The ChatGPT session when the runtime provides one. */
export const chatGptSession = Effect.map(
  Effect.serviceOption(ChatGptSession),
  Option.getOrUndefined
);

export function sourceCapabilityOperations(waiting: Waiting<{ session: typeof chatGptSession }>) {
  return {
    conversionStrategies: atomic((tx) => conversions.list(Settings.appLanguage(tx))),
    convertDocument: (strategyId: string, input: ConversionInput, context: ConversionContext) =>
      conversions.convert(strategyId, input, context),
    importCapability: waiting(
      async ({ session }, input: typeof importCapabilityInputSchema.Type) => {
        const path = decoderPath(input);
        const authentication = (() => {
          if (!session) return 'unavailable' as const;

          const auth: AuthManager = session.manager;

          return auth.sessionConfigured ? ('session_configured' as const) : ('signed_out' as const);
        })();

        return {
          kind: input.kind,
          recognized: input.kind !== 'other',
          status: path !== 'none' && path !== 'vision' ? 'supported' : 'unavailable',
          path,
          reason:
            path === 'none'
              ? 'no_decoder'
              : path === 'vision'
                ? 'provider_unverified'
                : 'local_decoder',
          provider: { authentication, capability: 'unverified' }
        } satisfies typeof importCapabilitySchema.Type;
      }
    )
  };
}
