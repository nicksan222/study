import { Inject, Injectable, Optional } from '@nestjs/common';
import { StudyError } from '@study/contracts';

import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { VoiceModels } from './voice-models.ts';
import type { SpeechAsset, SpeechFetch } from './voice-models.ts';

/** Replaces the network for model downloads, in tests. */
export const SPEECH_FETCH = Symbol('SPEECH_FETCH');

/**
 * Speech model files live beside the database in `<database>.voice`; an in-memory database has
 * nowhere to keep them, so local dictation is unsupported there.
 */
@Injectable()
export class VoiceModelsService {
  readonly directory: string | undefined;
  private readonly models = new Map<string, VoiceModels>();

  constructor(
    @Inject(STUDY_OPTIONS) options: StudyOptions,
    @Optional() @Inject(SPEECH_FETCH) private readonly request?: SpeechFetch
  ) {
    this.directory =
      options.databasePath === ':memory:' ? undefined : `${options.databasePath}.voice`;
  }

  /** The installer for the model kept at `path` inside the voice directory. */
  model(path: string, assets: readonly SpeechAsset[]): VoiceModels {
    if (!this.directory)
      throw new StudyError(
        'unsupported',
        'Local dictation needs a persistent application directory'
      );

    const root = path ? `${this.directory}/${path}` : this.directory;
    let models = this.models.get(root);

    if (!models) this.models.set(root, (models = new VoiceModels(root, assets, this.request)));

    return models;
  }
}

export type { VoiceModels } from './voice-models.ts';
