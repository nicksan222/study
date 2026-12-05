/** @file Model, tool, speech and outbound HTTP calls answered by the peer that launched the application. */
import { StudyError } from '@study/contracts';
import { createFixtureModel, encodeFixtureInput, fixtureGenerationSchema } from '@study/testing';

import type { AgentInvocations } from '../../../src/core/ai/agent-invocations.tokens.ts';
import type { Fetch } from '../../../src/core/http/http-fetch.service.ts';
import type { SpeechInput } from '../../../src/core/speech/speech.service.ts';
import {
  fetchTargetHeader,
  peerFailureSchema,
  peerPaths,
  peerSpeechReplySchema,
  peerToolReplySchema
} from './contract.ts';

function failureOf(body: unknown): Error | undefined {
  const failure = peerFailureSchema.safeParse(body);

  if (!failure.success) return undefined;

  const { kind, message } = failure.data.error;

  return kind ? new StudyError(kind, message) : new Error(message);
}

/** Posts one JSON call to the peer; a failure it reports is thrown as the error it stands for. */
async function call(peer: string, path: string, body: unknown, signal?: AbortSignal) {
  const response = await fetch(new URL(path, peer), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal
  });
  const reply: unknown = await response.json();
  const failure = failureOf(reply);

  if (failure) throw failure;

  if (!response.ok) throw new Error(`Peer ${path} answered ${response.status}`);

  return reply;
}

/** Every agent and tool call is answered by the peer's scripted expectations. */
export function remoteInvocations(peer: string): AgentInvocations {
  return {
    async model(_tier, { definition, input }) {
      const invocation = crypto.randomUUID();

      await call(peer, peerPaths.model, {
        invocation,
        id: definition.id,
        input: encodeFixtureInput(definition.input, input)
      });

      return createFixtureModel(async (answered, signal) =>
        fixtureGenerationSchema.parse(
          await call(peer, peerPaths.generate, { invocation, answered }, signal)
        )
      );
    },
    async executeTool({ definition, input }, run, signal) {
      const reply = peerToolReplySchema.parse(
        await call(
          peer,
          peerPaths.tool,
          { id: definition.id, input: encodeFixtureInput(definition.input, input) },
          signal
        )
      );

      return 'run' in reply ? run() : reply.value;
    }
  };
}

/** Outbound HTTP leaves through the peer, which answers it or sends it on. */
export function remoteFetch(peer: string): Fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const headers = new Headers(request.headers);

    headers.set(fetchTargetHeader, request.url);

    return fetch(new URL(peerPaths.fetch, peer), {
      method: request.method,
      headers,
      body: request.body ? await request.arrayBuffer() : undefined,
      signal: request.signal
    });
  };
}

/** Native recognition is answered by the peer; capture, installation and services stay real. */
export function remoteSpeech(peer: string) {
  return {
    async transcribe(input: SpeechInput, cancellation: AbortSignal) {
      return peerSpeechReplySchema.parse(await call(peer, peerPaths.speech, input, cancellation));
    }
  };
}
