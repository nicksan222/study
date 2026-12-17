import type { SpeechInput } from '#core/speech/speech.service';
import type { VoiceModelsService } from '#core/speech/voice-models.service';

import type { VoiceModel } from '../entities/voice-status.entity.ts';
import * as featureErrors from '../errors.ts';
import { ParakeetStrategy } from './parakeet.strategy.ts';

export type SpeechRecognitionAsset = Parameters<VoiceModelsService['model']>[1][number];

/** Recorded audio and the preferences recognition applies to it. */
export interface Dictation {
  readonly samples: readonly number[];
  readonly filterSilence: boolean;
  readonly denoise: boolean;
}

/** A recognition model: its catalog entry, pinned files and how recognition reads them. */
export abstract class SpeechRecognitionStrategy {
  abstract readonly model: VoiceModel;
  abstract readonly assets: readonly SpeechRecognitionAsset[];
  /** The recognition input, given the installed path of each asset by index. */
  abstract input(dictation: Dictation, assetPath: (index: number) => string): SpeechInput;
}

const parakeet = new ParakeetStrategy();

export const speechRecognitionStrategies: readonly SpeechRecognitionStrategy[] = [parakeet];

const strategiesById = new Map<string, SpeechRecognitionStrategy>();

for (const strategy of speechRecognitionStrategies) {
  const { id } = strategy.model;

  if (!/^[a-z0-9][a-z0-9-]*$/.test(id))
    throw featureErrors.invalidInput('Speech model identifiers must be lowercase slugs');

  if (strategiesById.has(id))
    throw featureErrors.invalidInput('Speech model identifiers must be unique');

  strategiesById.set(id, strategy);
}

export function selectSpeechRecognitionStrategy(
  modelId = parakeet.model.id
): SpeechRecognitionStrategy {
  const strategy = strategiesById.get(modelId);

  if (!strategy) throw featureErrors.invalidInput('Speech model is not registered');

  return strategy;
}

/** Parakeet keeps its files at the root of the voice directory; other models get their own. */
export function speechModelDirectory(strategy: SpeechRecognitionStrategy): string {
  return strategy.model.id === parakeet.model.id ? '' : `models/model-${strategy.model.id}`;
}
