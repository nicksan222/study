import type { SpeechInput } from './speech.types.ts';

export type { SpeechInput } from './speech.types.ts';

/** Host port: local speech recognition with installed model files; aborting stops it. */
export abstract class SpeechService {
  abstract transcribe(input: SpeechInput, cancellation: AbortSignal): Promise<{ text: string }>;
}
