import type { SpokenLine, SynthesisInput } from './speech-synthesis.types.ts';

/** Host port: reads lines aloud with installed model files; aborting stops it. */
export abstract class SpeechSynthesisService {
  /** One recording for each line, in their order. */
  abstract speak(input: SynthesisInput, cancellation: AbortSignal): Promise<readonly SpokenLine[]>;
}
