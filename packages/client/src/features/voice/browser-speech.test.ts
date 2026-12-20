import { afterEach, test, vi } from 'vite-plus/test';

import {
  allowBrowserService,
  browserSpeechAvailability,
  captureBrowserSpeech,
  installBrowserSpeech
} from './browser-speech';

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

/** A scripted recognizer: the test drives its lifecycle events. */
class FakeRecognition {
  static instances: FakeRecognition[] = [];
  static onDevice: Availability = 'available';
  static service: Availability = 'available';
  static available = vi.fn(async ({ processLocally }: { processLocally: boolean }) =>
    processLocally ? FakeRecognition.onDevice : FakeRecognition.service
  );
  static install = vi.fn(async () => false);
  static denied = false;

  lang = '';
  continuous = false;
  interimResults = true;
  processLocally = false;
  starts = 0;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  start = vi.fn(() => {
    this.starts += 1;
    queueMicrotask(() => {
      if (!FakeRecognition.denied) return this.onstart?.();

      this.onerror?.({ error: 'not-allowed' });
      this.onend?.();
    });
  });
  stop = vi.fn(() => queueMicrotask(() => this.onend?.()));
  abort = vi.fn();

  constructor() {
    FakeRecognition.instances.push(this);
  }

  say(...phrases: [text: string, final: boolean][]) {
    const results = phrases.map(([transcript, isFinal]) =>
      Object.assign([{ transcript: ` ${transcript} ` }], { isFinal })
    );

    this.onresult?.({ resultIndex: 0, results });
  }
}

function install(recognition: unknown = FakeRecognition) {
  FakeRecognition.instances = [];
  FakeRecognition.onDevice = 'available';
  FakeRecognition.service = 'available';
  FakeRecognition.denied = false;
  Object.assign(window, { SpeechRecognition: recognition });
}

function capture() {
  const chunks: string[] = [];
  const onError = vi.fn();
  const controller = new AbortController();
  const opened = captureBrowserSpeech({
    signal: controller.signal,
    chunkSeconds: 30,
    onChunk: (chunk) => chunks.push(chunk),
    onLevel: () => {},
    onError
  });

  return { chunks, onError, controller, opened };
}

afterEach(() => {
  Reflect.deleteProperty(window, 'SpeechRecognition');
  allowBrowserService(false);
});

test('maps on-device and online availability for one language', async ({ expect }) => {
  install();
  FakeRecognition.onDevice = 'downloadable';
  expect(await browserSpeechAvailability('it-IT')).toEqual({
    onDevice: 'downloadable',
    service: true
  });
  expect(FakeRecognition.available).toHaveBeenCalledWith({
    langs: ['it-IT'],
    processLocally: true
  });

  // Browsers before the availability API.
  install(class {});
  expect(await browserSpeechAvailability('en-US')).toEqual({
    onDevice: 'unavailable',
    service: true
  });

  Reflect.deleteProperty(window, 'SpeechRecognition');
  expect(await browserSpeechAvailability('en-US')).toEqual({
    onDevice: 'unavailable',
    service: false
  });
});

test('a refused language install is a model failure', async ({ expect }) => {
  install();
  await expect(installBrowserSpeech('en-US')).rejects.toMatchObject({ kind: 'model_unavailable' });
});

test('dictates on device across pauses and flushes when stopped', async ({ expect }) => {
  install();

  const { chunks, onError, opened } = capture();
  const dictation = await opened;
  const [recognition] = FakeRecognition.instances;

  expect(recognition).toMatchObject({ processLocally: true, continuous: true });

  recognition!.say(['hello', true], ['wor', false]);
  // A pause ends the recognizer; dictation keeps listening until the reader stops.
  recognition!.onend?.();
  recognition!.say(['again', true], ['and again', true]);

  expect(await dictation.stop()).toBe('');
  expect(chunks).toEqual(['hello', 'again and again']);
  expect(recognition!.starts).toBe(2);
  expect(onError).not.toHaveBeenCalled();
});

test('uses the online service only after the reader allows it', async ({ expect }) => {
  install();
  FakeRecognition.onDevice = 'unavailable';
  await expect(capture().opened).rejects.toMatchObject({ kind: 'unsupported' });
  expect(FakeRecognition.instances).toHaveLength(0);

  allowBrowserService(true);
  await capture().opened;
  expect(FakeRecognition.instances[0]!.processLocally).toBe(false);
});

test('survives silence but reports a failed recognizer', async ({ expect }) => {
  install();

  const { onError, opened } = capture();

  await opened;
  const [recognition] = FakeRecognition.instances;

  recognition!.onerror?.({ error: 'no-speech' });
  expect(onError).not.toHaveBeenCalled();

  recognition!.onerror?.({ error: 'network' });
  expect(onError).toHaveBeenCalledOnce();
  expect(recognition!.abort).toHaveBeenCalledOnce();
});

test('a denied microphone fails the start and cancellation aborts it', async ({ expect }) => {
  install();
  FakeRecognition.denied = true;
  await expect(capture().opened).rejects.toMatchObject({ kind: 'unsupported' });

  FakeRecognition.denied = false;
  const cancelled = capture();

  await cancelled.opened;
  cancelled.controller.abort();
  expect(FakeRecognition.instances.at(-1)!.abort).toHaveBeenCalledOnce();
});
