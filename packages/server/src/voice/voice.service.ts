import { Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';

import { SpeechService, VoiceModelsService } from '#core/speech';
import { SettingsService } from '#settings';

import type { DictationInput } from './dto/transcribe.dto.ts';
import type { Transcription } from './entities/transcription.entity.ts';
import type { VoiceInstallationId, VoiceStatus } from './entities/voice-status.entity.ts';
import * as featureErrors from './errors.ts';
import {
  SpeechRecognitionStrategy,
  speechModelDirectory,
  speechRecognitionStrategies
} from './strategies/speech-recognition.strategy.ts';
import { ModelInstallation } from './support/model-installation.ts';

/** Recognition that has not finished in this time is stopped. */
const recognitionTimeoutMs = 120_000;

/** The installation of the recognition model, and cancellable local dictation with it. */
@Injectable()
export class VoiceService implements OnModuleDestroy {
  private readonly model: ModelInstallation;

  constructor(
    private readonly strategy: SpeechRecognitionStrategy,
    voiceModels: VoiceModelsService,
    private readonly speech: SpeechService,
    private readonly settings: SettingsService
  ) {
    this.model = new ModelInstallation(() =>
      voiceModels.model(speechModelDirectory(strategy), strategy.assets)
    );
  }

  async status(): Promise<VoiceStatus> {
    return {
      ...(await this.model.status()),
      modelId: this.strategy.model.id,
      models: speechRecognitionStrategies.map(({ model }) => model)
    };
  }

  async install(signal?: AbortSignal): Promise<Record<string, never>> {
    await this.model.install(signal);

    return {};
  }

  async cancelInstall(installationId: VoiceInstallationId): Promise<Record<string, never>> {
    await this.model.cancel(installationId);

    return {};
  }

  async remove(): Promise<Record<string, never>> {
    await this.model.remove();

    return {};
  }

  async transcribe({ samples }: DictationInput, signal?: AbortSignal): Promise<Transcription> {
    return this.model.use(async (models, cancellation) => {
      if ((await models.status()).state !== 'ready') throw featureErrors.modelUnavailable();

      const { filterSilence, denoise } = await this.settings.voiceSettings();
      const timeout = AbortSignal.timeout(recognitionTimeoutMs);

      try {
        return await this.speech.transcribe(
          this.strategy.input({ samples, filterSilence, denoise: denoise ?? false }, (index) =>
            models.path(index)
          ),
          AbortSignal.any([cancellation, timeout])
        );
      } catch (error) {
        if (timeout.aborted) throw featureErrors.cancelled();

        throw error;
      }
    }, signal);
  }

  async onModuleDestroy(): Promise<void> {
    await this.model.close();
  }
}
