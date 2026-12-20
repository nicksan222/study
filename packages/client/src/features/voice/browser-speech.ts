import type { Locale } from '@study/localization';
/**
 * Dictation through the browser's own speech recognition, for apps whose Study server cannot
 * run a speech model. On-device recognition needs the language pack installed from a click;
 * the browser's online service sends audio to its vendor and needs the reader's consent.
 */
import { StudyError } from '@study/server/api';

import { deferredPromise } from '#client/lib/deferred-promise.ts';

import type { DictationAcquire, DictationCapture } from './session';

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

type AvailabilityOptions = { langs: string[]; processLocally?: boolean };

interface RecognitionAlternative {
  readonly transcript: string;
}

interface RecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: RecognitionAlternative;
}

interface RecognitionResultEvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [index: number]: RecognitionResult };
}

interface RecognitionErrorEvent {
  readonly error: string;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface RecognitionConstructor {
  new (): Recognition;
  available?: (options: AvailabilityOptions) => Promise<Availability>;
  install?: (options: AvailabilityOptions) => Promise<boolean>;
}

declare global {
  interface Window {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  }
}

function recognitionConstructor(): RecognitionConstructor | undefined {
  if (typeof window === 'undefined') return undefined;

  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

/** The recognition language for the app language; recognizers need one tag up front. */
/** Whether this browser offers speech recognition at all. */
export function browserSpeechSupported() {
  return recognitionConstructor() !== undefined;
}

export function speechLanguage(locale: Locale) {
  return locale === 'italian' ? 'it-IT' : 'en-US';
}

function documentLanguage() {
  return speechLanguage(document.documentElement.lang === 'it' ? 'italian' : 'english');
}

/** What this browser offers for `lang`: an on-device pack, its online service, or neither. */
export type BrowserSpeech = {
  onDevice: Availability;
  service: boolean;
};

const unsupported: BrowserSpeech = { onDevice: 'unavailable', service: false };

async function availability(
  Recognition: RecognitionConstructor,
  options: AvailabilityOptions
): Promise<Availability> {
  try {
    return (await Recognition.available?.(options)) ?? 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export async function browserSpeechAvailability(lang: string): Promise<BrowserSpeech> {
  const Recognition = recognitionConstructor();

  if (!Recognition) return unsupported;

  // Browsers before the availability API only offer their online service.
  if (!Recognition.available) return { onDevice: 'unavailable', service: true };

  const [onDevice, service] = await Promise.all([
    availability(Recognition, { langs: [lang], processLocally: true }),
    availability(Recognition, { langs: [lang], processLocally: false })
  ]);

  return { onDevice, service: service === 'available' };
}

/** Installs the on-device pack for `lang`; browsers allow this only from a user gesture. */
export async function installBrowserSpeech(lang: string) {
  const installed = await recognitionConstructor()?.install?.({ langs: [lang] });

  if (!installed)
    throw new StudyError('model_unavailable', 'The browser did not install speech recognition');
}

const serviceConsentKey = 'study.voice.browser-service';

const consentListeners = new Set<() => void>();

function readConsent() {
  try {
    return localStorage.getItem(serviceConsentKey) === 'allowed';
  } catch {
    return false;
  }
}

let serviceConsent = typeof localStorage === 'undefined' ? false : readConsent();

/** Whether the reader allowed this browser's online recognition service to receive audio. */
export function browserServiceAllowed() {
  return serviceConsent;
}

export function allowBrowserService(allowed: boolean) {
  serviceConsent = allowed;

  try {
    if (allowed) localStorage.setItem(serviceConsentKey, 'allowed');
    else localStorage.removeItem(serviceConsentKey);
  } catch {
    // Consent then lasts for this page only.
  }

  for (const listener of consentListeners) listener();
}

export function subscribeBrowserServiceConsent(listener: () => void) {
  consentListeners.add(listener);

  return () => {
    consentListeners.delete(listener);
  };
}

/** Recognition may run when the pack is installed, or the reader allowed the online service. */
export function browserSpeechReady(speech: BrowserSpeech | undefined, consent: boolean) {
  return speech?.onDevice === 'available' || (!!speech?.service && consent);
}

const meterIntervalMs = 80;

/** Best-effort input level for the waveform; recognition does not depend on it. */
function meterLevels(onLevel: (level: number) => void) {
  let stopped = false;
  let release = () => {};

  void (async () => {
    const stream = await navigator.mediaDevices?.getUserMedia({ audio: true });

    if (!stream) return;

    const context = new AudioContext();
    const analyser = context.createAnalyser();
    const samples = new Float32Array(analyser.fftSize);

    context.createMediaStreamSource(stream).connect(analyser);

    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);

      let power = 0;

      for (const sample of samples) power += sample * sample;

      onLevel(Math.sqrt(power / samples.length));
    }, meterIntervalMs);

    release = () => {
      clearInterval(timer);

      for (const track of stream.getTracks()) track.stop();

      void context.close();
    };

    if (stopped) release();
  })().catch(() => {});

  return () => {
    stopped = true;
    release();
  };
}

/** Errors a continuous session survives: silence, and the abort this module requested. */
const recoverableErrors = new Set(['no-speech', 'aborted']);

/** One dictation through browser recognition; each final result is a text chunk. */
export const captureBrowserSpeech: DictationAcquire<string> = async ({
  signal,
  onChunk,
  onLevel,
  onError
}) => {
  const Recognition = recognitionConstructor();
  const lang = documentLanguage();
  const speech = await browserSpeechAvailability(lang);

  if (!Recognition || !browserSpeechReady(speech, browserServiceAllowed()))
    throw new StudyError('unsupported', 'Browser speech recognition is not ready');

  const recognition = new Recognition();
  const opened = deferredPromise<void>();
  const ended = deferredPromise<void>();
  let phase: 'starting' | 'listening' | 'stopping' | 'closed' = 'starting';
  let stopMeter = () => {};

  recognition.lang = lang;
  recognition.continuous = true;
  recognition.interimResults = false;

  if (speech.onDevice === 'available') recognition.processLocally = true;

  const close = () => {
    phase = 'closed';
    recognition.onstart = recognition.onend = recognition.onresult = recognition.onerror = null;
    signal.removeEventListener('abort', cancel);
    stopMeter();
    ended.resolve();
  };
  const fail = (reason: string) => {
    const starting = phase === 'starting';

    if (phase === 'closed') return;

    recognition.abort();
    close();

    if (starting) opened.reject(new StudyError('unsupported', reason));
    else onError();
  };
  const cancel = () => {
    if (phase === 'closed') return;

    recognition.abort();
    close();
    opened.reject(signal.reason ?? new DOMException('Cancelled', 'AbortError'));
  };

  recognition.onstart = () => {
    if (phase !== 'starting') return;

    phase = 'listening';
    stopMeter = meterLevels(onLevel);
    opened.resolve();
  };
  recognition.onresult = (event) => {
    const finals: string[] = [];

    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const text = result?.isFinal ? result[0]?.transcript.trim() : undefined;

      if (text) finals.push(text);
    }

    // One event is one chunk, so a burst of phrases cannot look like a transcription backlog.
    if (finals.length) onChunk(finals.join(' '));
  };
  recognition.onerror = (event) => {
    if (!recoverableErrors.has(event.error)) fail(event.error);
  };
  recognition.onend = () => {
    if (phase === 'stopping') close();
    else if (phase === 'starting') fail('ended before starting');
    else if (phase === 'listening') {
      // Recognizers end after a pause; dictation lasts until the reader stops it.
      try {
        recognition.start();
      } catch {
        fail('could not restart');
      }
    }
  };

  if (signal.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError');

  signal.addEventListener('abort', cancel, { once: true });

  try {
    recognition.start();
  } catch {
    fail('could not start');
  }

  await opened.promise;

  return {
    async stop() {
      if (phase === 'listening') {
        phase = 'stopping';
        stopMeter();
        recognition.stop();
      }

      await ended.promise;

      return '';
    },
    cancel() {
      if (phase === 'closed') return;

      recognition.abort();
      close();
    }
  } satisfies DictationCapture<string>;
};
