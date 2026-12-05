/**
 * @file Runs one test application in its own process for browser journeys. The first argument is
 * its JSON `LaunchOptions`; once both listeners accept requests it prints one `{ url, control }`
 * line, and it closes when signalled or when its standard input ends.
 */
import 'reflect-metadata';
import { RPCHandler } from '@orpc/server/fetch';
import { rpcPath, wireJsonSerializers } from '@study/contracts';

import { toORPCError } from '../../../src/core/rpc/failures.ts';
import { SpeechService } from '../../../src/core/speech/speech.service.ts';
import { SPEECH_RECOGNITION } from '../../../src/voice/voice.service.ts';
import { createTestApp, speechRecognitionStrategies, TestClock } from '../create-test-app.ts';
import type { TestOverride } from '../create-test-app.ts';
import { launchOptionsSchema } from './contract.ts';
import { remoteFetch, remoteInvocations, remoteSpeech } from './remote.ts';
import { controlRouter } from './router.ts';

const options = launchOptionsSchema.parse(JSON.parse(process.argv[2] ?? '{}'));
const [recognition] = speechRecognitionStrategies;

if (options.voice && !recognition) throw new Error('No speech recognition model is registered');

const fetch = remoteFetch(options.peer);
const clock = new TestClock(options.wallTime);
const overrides: TestOverride[] =
  options.voice && recognition
    ? [
        { provide: SPEECH_RECOGNITION, useValue: { ...recognition, assets: options.voice.assets } },
        { provide: SpeechService, useValue: remoteSpeech(options.peer) }
      ]
    : [];
const app = await createTestApp({
  clock,
  modelUpdateNotices: options.modelUpdateNotices,
  ai: options.ai ? remoteInvocations(options.peer) : undefined,
  fetch,
  speechFetch: (url, init) => fetch(url, init),
  overrides
});
const handler = new RPCHandler(controlRouter(app, clock), {
  customJsonSerializers: wireJsonSerializers,
  clientInterceptors: [
    async ({ next }) => {
      try {
        return await next();
      } catch (error) {
        throw toORPCError(error);
      }
    }
  ]
});
const control = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const { matched, response } = await handler.handle(request, { prefix: rpcPath, context: {} });

    return matched ? response : new Response(null, { status: 404 });
  }
});

let closing: Promise<void> | undefined;

const close = () => {
  closing ??= Promise.all([control.stop(true), app.close()]).then(
    () => process.stdin.destroy(),
    (error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exitCode = 1;
      process.stdin.destroy();
    }
  );
};

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, close);

process.stdin.resume();
process.stdin.once('end', close);

// Announced last, so a parent that signals as soon as it reads the line reaches the handlers.
process.stdout.write(`${JSON.stringify({ url: app.url, control: control.url.href })}\n`);
