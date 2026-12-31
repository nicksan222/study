export interface SpeechAsset {
  readonly filename: string;
  readonly url: string;
  readonly size: number;
  readonly sha256: string;
}

export interface VoiceModelStatus {
  readonly state: 'downloading' | 'ready' | 'missing';
  readonly downloadedBytes: number;
  readonly totalBytes: number;
}

/** One speech model's files where the host keeps them. Nothing is downloaded until `install`. */
export interface VoiceModels {
  /** Where the recognizer finds the asset at `index` once the model is ready. */
  path(index: number): string;
  status(): Promise<VoiceModelStatus>;
  /**
   * Whether files that were ready no longer are what was installed, asked after work on them
   * failed. Such a model is missing from then on, so that it can be installed again.
   */
  foundDamaged(): Promise<boolean>;
  install(signal: AbortSignal): Promise<void>;
  remove(): Promise<void>;
}
