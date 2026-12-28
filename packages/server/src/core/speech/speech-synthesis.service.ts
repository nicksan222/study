export type SpokenLanguage = 'en' | 'it';

/** The installed files of the voice, by the role each has. */
export interface SynthesisFiles {
  readonly durationPredictor: string;
  readonly textEncoder: string;
  readonly vectorEstimator: string;
  readonly vocoder: string;
  readonly ttsJson: string;
  readonly unicodeIndexer: string;
  readonly voiceStyle: string;
}

export interface SynthesisInput {
  readonly lines: readonly string[];
  readonly language: SpokenLanguage;
  readonly files: SynthesisFiles;
}

/** One line read aloud: a single channel of samples between -1 and 1. */
export interface SpokenLine {
  readonly samples: Float32Array<ArrayBuffer>;
  readonly sampleRate: number;
}

/** Host port: reads lines aloud with installed model files; aborting stops it. */
export abstract class SpeechSynthesisService {
  /** One recording for each line, in their order. */
  abstract speak(input: SynthesisInput, cancellation: AbortSignal): Promise<readonly SpokenLine[]>;
}
