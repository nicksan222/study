/**
 * @file Runs one test application in its own process for browser journeys. The first argument is
 * its JSON `LaunchOptions`; once both listeners accept requests it prints one `{ url, control }`
 * line, and it closes when signalled or when its standard input ends.
 */
import 'reflect-metadata';
import { onError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { rpcPath, wireJsonSerializers } from '@study/server/api';

import { SpeechService } from '#core/speech';

import { announceServer } from '../../../src/bootstrap.ts';
import { AGENT_INVOCATIONS } from '../../../src/core/ai/agent-invocations.tokens.ts';
import { throwRpcFailure } from '../../../src/core/rpc/failures.ts';
import { SpeechRecognitionStrategy } from '../../../src/voice/strategies/speech-recognition.strategy.ts';
import { createTestApp, speechRecognitionStrategies, TestClock } from '../create-test-app.ts';
import { ScriptedNarrator, serveVoice, voiceUrl } from '../narrator.ts';
import { launchOptionsSchema } from './contract.ts';
import { remoteFetch, remoteInvocations, remoteSpeech } from './remote.ts';
import { controlRouter } from './router.ts';

const options = launchOptionsSchema.parse(JSON.parse(process.argv[2] ?? '{}'));

const [recognition] = speechRecognitionStrategies;

if (options.voice && !recognition) throw new Error('No speech recognition model is registered');

const peerFetch = remoteFetch(options.peer);

const fetch: typeof peerFetch = (input, init) =>
  options.narrator && new Request(input).url === voiceUrl ? serveVoice() : peerFetch(input, init);

const clock = new TestClock(options.wallTime);

const app = await createTestApp({
  clock,
  databasePath: options.databasePath,
  port: options.port,
  modelUpdateNotices: options.modelUpdateNotices,
  fetch,
  configure(builder) {
    if (options.ai)
      builder.overrideProvider(AGENT_INVOCATIONS).useValue(remoteInvocations(options.peer));

    if (options.narrator) new ScriptedNarrator().configure(builder);

    if (options.voice && recognition) {
      builder
        .overrideProvider(SpeechRecognitionStrategy)
        .useValue(Object.assign(Object.create(recognition), { assets: options.voice.assets }));
      builder.overrideProvider(SpeechService).useValue(remoteSpeech(options.peer));
    }
  }
});

const handler = new RPCHandler(controlRouter(app, clock), {
  customJsonSerializers: wireJsonSerializers,
  clientInterceptors: [onError(throwRpcFailure)]
});

const control = Bun.serve({
  hostname: '127.0.0.1',
  idleTimeout: 0,
  port: options.controlPort ?? 0,
  async fetch(request) {
    const { matched, response } = await handler.handle(request, { prefix: rpcPath, context: {} });

    return matched ? response : new Response(null, { status: 404 });
  }
});

announceServer({ url: app.url, control: control.url.href }, () =>
  Promise.all([control.stop(true), app.close()])
);
