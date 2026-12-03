/** @file Owns capabilities within this feature. */

import type { importCapabilityInputSchema, importCapabilitySchema } from '@study/contracts';
import { atomic, ChatGptSession, optional } from '@study/server';
import type { Waiting } from '@study/server';

import { Settings } from '#server/features/settings/index';
import { decoderPath } from '#server/features/sources/decoders/capability';
import { conversions } from '#server/features/sources/service/conversion/chatgpt';

/** The ChatGPT session when the runtime provides one. */
export const chatGptSession = optional(ChatGptSession);

export function sourceCapabilityOperations(waiting: Waiting<{ session: typeof chatGptSession }>) {
  return {
    conversionStrategies: atomic((tx) => conversions.list(Settings.appLanguage(tx))),
    convertDocument: conversions.convert,
    importCapability: waiting(
      async ({ session }, input: typeof importCapabilityInputSchema.Type) => {
        const path = decoderPath(input);
        const authentication = !session
          ? 'unavailable'
          : session.manager.sessionConfigured
            ? 'session_configured'
            : 'signed_out';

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
