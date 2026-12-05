import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { StudyError, voiceInstallationIdSchema } from '@study/contracts';
import type {
  DictationInput,
  Transcription,
  VoiceInstallationId,
  VoiceStatus
} from '@study/contracts';

import { SpeechService } from '../core/speech/speech.service.ts';
import { VoiceModelsService } from '../core/speech/voice-models.service.ts';
import type { VoiceModels } from '../core/speech/voice-models.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import {
  speechModelDirectory,
  speechRecognitionStrategies
} from './strategies/speech-recognition.strategy.ts';
import type { SpeechRecognitionStrategy } from './strategies/speech-recognition.strategy.ts';

/** The speech recognition strategy dictation installs and runs. */
export const SPEECH_RECOGNITION = Symbol('SPEECH_RECOGNITION');

/** Recognition that has not finished in this time is stopped. */
const recognitionTimeoutMs = 120_000;

type Operation = 'installing' | 'removing' | 'transcribing';

interface Installation {
  readonly id: VoiceInstallationId;
  readonly controller: AbortController;
  readonly finished: Promise<void>;
}

const none = Symbol('none');

/** Waits for `work` to stop; its outcome belongs to the operation that started it. */
async function settled(work: Promise<unknown> | undefined): Promise<void> {
  await work?.then(
    () => none,
    () => none
  );
}

function failure(error: unknown): StudyError {
  return error instanceof StudyError
    ? error
    : new StudyError('internal', 'Speech model operation failed', { cause: error });
}

/**
 * Explicit installation and removal of the speech model, and cancellable local dictation. Model
 * operations exclude each other: each keeps its claim until its native work has stopped.
 */
@Injectable()
export class VoiceService implements OnModuleDestroy {
  private readonly shutdown = new AbortController();
  private active: Operation | undefined;
  private installation: Installation | undefined;
  private work: Promise<unknown> | undefined;

  constructor(
    @Inject(SPEECH_RECOGNITION) private readonly strategy: SpeechRecognitionStrategy,
    private readonly voiceModels: VoiceModelsService,
    private readonly speech: SpeechService,
    private readonly settings: SettingsService
  ) {}

  async status(): Promise<VoiceStatus> {
    const current = this.installation;
    const snapshot = await this.models().status();
    const downloading = snapshot.state === 'downloading' && current === this.installation;

    return {
      ...snapshot,
      ...(downloading && current ? { installationId: current.id } : {}),
      modelId: this.strategy.model.id,
      models: speechRecognitionStrategies.map(({ model }) => model)
    };
  }

  /** Downloads and verifies the model files; resolves once they are ready. */
  async install(signal?: AbortSignal): Promise<Record<string, never>> {
    const models = this.models();

    return this.exclusive('installing', async () => {
      const id = voiceInstallationIdSchema.parse(crypto.randomUUID());
      const controller = new AbortController();
      const finished = models.install(this.signal(signal, controller.signal));

      this.installation = { id, controller, finished };
      this.work = finished;

      try {
        await finished;
      } finally {
        this.installation = undefined;
        this.work = undefined;
      }

      return {};
    });
  }

  /** Stops the named download and waits for its partial files to be removed. */
  async cancelInstall(installationId: VoiceInstallationId): Promise<Record<string, never>> {
    await this.stopInstallation(installationId);

    return {};
  }

  async remove(): Promise<Record<string, never>> {
    const models: VoiceModels = this.models();

    return this.exclusive('removing', async () => {
      const removal = models.remove();

      this.work = removal;

      try {
        await removal;
      } finally {
        this.work = undefined;
      }

      return {};
    });
  }

  async transcribe({ samples }: DictationInput, signal?: AbortSignal): Promise<Transcription> {
    const models = this.models();

    return this.exclusive('transcribing', async () => {
      if ((await models.status()).state !== 'ready')
        throw new StudyError('model_unavailable', 'Install speech recognition in Voice settings');

      const { filterSilence, denoise } = this.settings.voiceSettings();
      const timeout = AbortSignal.timeout(recognitionTimeoutMs);
      const recognition = this.speech.transcribe(
        this.strategy.input({ samples, filterSilence, denoise: denoise ?? false }, (index) =>
          models.path(index)
        ),
        this.signal(signal, timeout)
      );

      this.work = recognition;

      try {
        return await recognition;
      } catch (error) {
        if (timeout.aborted) throw new StudyError('cancelled', 'Speech recognition timed out');

        throw error;
      } finally {
        // Native recognition must stop before another model operation may start.
        await settled(recognition);
        this.work = undefined;
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.shutdown.abort();
    await settled(this.stopInstallation());
    await settled(this.work);
  }

  private models(): VoiceModels {
    return this.voiceModels.model(speechModelDirectory(this.strategy), this.strategy.assets);
  }

  private signal(...signals: (AbortSignal | undefined)[]): AbortSignal {
    return AbortSignal.any([
      this.shutdown.signal,
      ...signals.filter((signal) => signal !== undefined)
    ]);
  }

  /** Runs `work` while no other model operation runs; the claim lasts until `work` settles. */
  private async exclusive<T>(operation: Operation, work: () => Promise<T>): Promise<T> {
    if (this.active) throw new StudyError('invalid_input', 'Speech models are in use');

    this.active = operation;

    try {
      return await work();
    } finally {
      this.active = undefined;
    }
  }

  private async stopInstallation(installationId?: VoiceInstallationId): Promise<void> {
    const current = this.installation;

    if (!current || (installationId !== undefined && current.id !== installationId)) return;

    current.controller.abort();

    try {
      await current.finished;
    } catch (error) {
      const stopped = failure(error);

      if (stopped.kind === 'cancelled') return;

      throw stopped;
    }

    throw new StudyError('invalid_input', 'Speech model is already installed');
  }
}
