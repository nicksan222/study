import { StudyError } from '@study/contracts';
import { speechRecognitionStrategies } from '@study/server/testing';
import type { TestOverride } from '@study/server/testing';
import { createControlledOperation } from '@study/testing';

import { SpeechService } from '../../../../server/src/core/speech/speech.service.ts';
import type { SpeechInput } from '../../../../server/src/core/speech/speech.service.ts';
import { SPEECH_RECOGNITION } from '../../../../server/src/voice/voice.service.ts';

const [recognition] = speechRecognitionStrategies;

/** Controls only the native inference boundary; installation, services, RPC and capture stay real. */
export function createVoiceMock() {
  if (!recognition) throw new Error('No speech recognition model is registered');

  const lifetime = new AbortController();
  const bodies = ['browser-asr-fixture', 'browser-vad-fixture'].map((text) =>
    new TextEncoder().encode(text)
  );
  const assets = bodies.map((body, index) => ({
    filename: `speech-fixture-${index}.gguf`,
    url: `https://voice-fixture.invalid/${index}`,
    size: body.length,
    sha256: new Bun.CryptoHasher('sha256').update(body).digest('hex')
  }));
  const plans: {
    consumed: boolean;
    execute: (input: SpeechInput, signal: AbortSignal) => Promise<{ text: string }>;
  }[] = [];

  const failures: Error[] = [];
  const fail = (message: string): never => {
    const error = new Error(message);

    failures.push(error);

    throw error;
  };
  let downloads = 0;
  let download: ReturnType<typeof createControlledOperation<void, void>> | undefined;

  async function speechFetch(url: string, options?: RequestInit) {
    downloads++;
    const index = assets.findIndex((asset) => asset.url === url);

    if (index < 0) fail(`Unexpected voice fixture download: ${url}`);

    if (download) {
      const held = download;

      download = undefined;
      const signal = options?.signal
        ? AbortSignal.any([lifetime.signal, options.signal])
        : lifetime.signal;

      await held.run(undefined, signal);
    }

    return new Response(bodies[index]);
  }

  const speech = {
    transcribe: async (input: SpeechInput, signal: AbortSignal) => {
      const plan = plans.find((entry) => !entry.consumed);

      if (!plan) return fail('Unexpected native voice inference');

      plan.consumed = true;

      return plan.execute(input, AbortSignal.any([lifetime.signal, signal]));
    }
  };

  const overrides: readonly TestOverride[] = [
    { provide: SPEECH_RECOGNITION, useValue: { ...recognition, assets } },
    { provide: SpeechService, useValue: speech }
  ];

  return {
    speechFetch,
    overrides,
    get downloads() {
      return downloads;
    },
    holdDownload() {
      if (download) throw new Error('A download is already held');

      const held = createControlledOperation<void, void>(() => undefined, { hold: true });

      download = held;

      return { called: held.called, aborted: held.aborted, release: held.release };
    },
    next(
      outcome: { text: string } | { error: 'transient' },
      { hold, completeAfterAbort = false }: { hold?: boolean; completeAfterAbort?: boolean } = {}
    ) {
      const aborted = Promise.withResolvers<void>();
      const settled = Promise.withResolvers<void>();

      const operation = createControlledOperation(
        (_: SpeechInput) => {
          if ('error' in outcome)
            throw new StudyError(outcome.error, 'Voice fixture inference failed');

          return outcome;
        },
        { hold, onSettled: () => settled.resolve() }
      );
      const plan = {
        consumed: false,
        execute: (input: SpeechInput, signal: AbortSignal) =>
          completeAfterAbort
            ? finishAfterAbort(signal, aborted.resolve, () => operation.run(input, lifetime.signal))
            : operation.run(input, signal)
      };

      plans.push(plan);

      return {
        called: operation.called,
        aborted: completeAfterAbort ? aborted.promise : operation.aborted,
        settled: settled.promise,
        release: operation.release,
        withdraw() {
          if (plan.consumed) return;

          const index = plans.indexOf(plan);

          if (index >= 0) plans.splice(index, 1);
        }
      };
    },
    [Symbol.dispose]() {
      lifetime.abort();

      if (failures.length) throw new AggregateError(failures, 'Unexpected voice fixture calls');

      if (download) throw new Error('Unused held voice download');

      if (plans.some((plan) => !plan.consumed))
        throw new Error('Unused native voice inference expectation');
    }
  };
}

async function finishAfterAbort<T>(
  signal: AbortSignal,
  observeAbort: () => void,
  perform: () => Promise<T>
) {
  signal.addEventListener('abort', observeAbort, { once: true });

  try {
    if (signal.aborted) observeAbort();

    return await perform();
  } finally {
    signal.removeEventListener('abort', observeAbort);
  }
}
