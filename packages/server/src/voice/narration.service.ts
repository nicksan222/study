import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';
import { SpeechSynthesisService, VoiceModelsService } from '#core/speech';
import type { SpokenLine, SpokenLanguage } from '#core/speech';

import type { ModelInstallationStatus } from './entities/voice-status.entity.ts';
import { SupertonicStrategy } from './strategies/supertonic.strategy.ts';
import { ModelInstallation } from './support/model-installation.ts';
import { ModelOwner } from './support/model-owner.ts';

/** The installation of the narrator's voice, and reading text aloud with it. */
@Injectable()
export class NarrationService extends ModelOwner {
  protected readonly model: ModelInstallation;

  constructor(
    private readonly strategy: SupertonicStrategy,
    voiceModels: VoiceModelsService,
    private readonly synthesis: SpeechSynthesisService
  ) {
    super();
    this.model = new ModelInstallation(() =>
      voiceModels.model(strategy.directory, strategy.assets)
    );
  }

  async status(): Promise<ModelInstallationStatus> {
    return this.model.status();
  }

  /** One recording for each line, or nothing while no voice is installed. */
  async narrate(
    lines: readonly string[],
    language: SpokenLanguage,
    signal: AbortSignal
  ): Promise<readonly SpokenLine[] | undefined> {
    if (!(await this.ready())) return undefined;

    return this.model.use(
      async (models, cancellation) =>
        this.synthesis.speak(
          { lines, language, files: this.strategy.files((index) => models.path(index)) },
          cancellation
        ),
      signal
    );
  }

  private async ready(): Promise<boolean> {
    try {
      return (await this.status()).state === 'ready';
    } catch (error) {
      if (error instanceof StudyError && error.kind === 'unsupported') return false;

      throw error;
    }
  }
}
