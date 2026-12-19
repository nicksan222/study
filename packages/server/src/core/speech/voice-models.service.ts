import type { SpeechAsset, VoiceModels } from './voice-models.types.ts';

export type { VoiceModels } from './voice-models.types.ts';

/** Host port: the explicit installation of speech model files. */
export abstract class VoiceModelsService {
  /** The installer for the model the host keeps at `path`; throws `unsupported` without storage. */
  abstract model(path: string, assets: readonly SpeechAsset[]): VoiceModels;
}
