/** @file Reports which source types can be imported. */

import type { importCapabilityInputSchema, importCapabilitySchema } from '@study/contracts';
import { ChatGptSession } from '@study/server';
import { Effect, Option } from 'effect';

import { decoderPath } from '#server/features/sources/decoders/capability';

function decoderSupport(path: ReturnType<typeof decoderPath>) {
  if (path === 'none') return { status: 'unavailable', reason: 'no_decoder' } as const;

  if (path === 'vision') return { status: 'unavailable', reason: 'provider_unverified' } as const;

  return { status: 'supported', reason: 'local_decoder' } as const;
}

export const importCapability = Effect.fnUntraced(function* (
  input: typeof importCapabilityInputSchema.Type
) {
  const session = yield* Effect.serviceOption(ChatGptSession);
  const path = decoderPath(input);
  const authentication = Option.match(session, {
    onNone: () => 'unavailable' as const,
    onSome: ({ manager }) => (manager.sessionConfigured ? 'session_configured' : 'signed_out')
  });

  return {
    kind: input.kind,
    recognized: input.kind !== 'other',
    path,
    ...decoderSupport(path),
    provider: { authentication, capability: 'unverified' }
  } satisfies typeof importCapabilitySchema.Type;
});
