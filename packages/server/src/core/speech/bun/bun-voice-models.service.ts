import { Inject, Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';
import { STUDY_OPTIONS } from '#core/config';
import type { StudyOptions } from '#core/config';
import { HttpFetch } from '#core/http';

import { VoiceModelsService } from '../voice-models.service.ts';
import type { SpeechAsset } from '../voice-models.types.ts';
import { FileVoiceModels } from './voice-models.ts';

/**
 * Speech model files live beside the database in `<database>.voice`; an in-memory database has
 * nowhere to keep them, so local dictation is unsupported there.
 */
@Injectable()
export class BunVoiceModelsService extends VoiceModelsService {
  readonly directory: string | undefined;
  private readonly models = new Map<string, FileVoiceModels>();

  constructor(
    @Inject(STUDY_OPTIONS) options: StudyOptions,
    private readonly http: HttpFetch
  ) {
    super();
    this.directory =
      options.databasePath === ':memory:' ? undefined : `${options.databasePath}.voice`;
  }

  /** The installer for the model kept at `path` inside the voice directory. */
  model(path: string, assets: readonly SpeechAsset[]): FileVoiceModels {
    if (!this.directory)
      throw new StudyError(
        'unsupported',
        'Local dictation needs a persistent application directory'
      );

    const root = path ? `${this.directory}/${path}` : this.directory;
    let models = this.models.get(root);

    if (!models)
      this.models.set(root, (models = new FileVoiceModels(root, assets, this.http.fetch)));

    return models;
  }
}
