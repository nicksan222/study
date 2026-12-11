export interface SpeechInput {
  readonly samples: readonly number[];
  readonly modelPath: string;
  readonly vadPath: string;
  readonly filterSilence: boolean;
  readonly denoise?: boolean;
}
