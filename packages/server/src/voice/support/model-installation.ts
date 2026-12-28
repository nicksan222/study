import { StudyError } from '#api/errors';
import type { VoiceModels } from '#core/speech';

import { voiceInstallationIdSchema } from '../entities/voice-status.entity.ts';
import type {
  ModelInstallationStatus,
  VoiceInstallationId
} from '../entities/voice-status.entity.ts';
import * as featureErrors from '../errors.ts';

interface Download {
  readonly id: VoiceInstallationId;
  readonly controller: AbortController;
  readonly finished: Promise<void>;
}

function failure(error: unknown): StudyError {
  return error instanceof StudyError ? error : featureErrors.internalFailure({ cause: error });
}

/**
 * Explicit installation, use and removal of one speech model. Operations exclude each other: each
 * keeps its claim until its native work has stopped.
 */
export class ModelInstallation {
  private readonly shutdown = new AbortController();
  private claimed = false;
  private download: Download | undefined;
  private work: Promise<unknown> | undefined;

  /** `models` is asked each time because a host without storage refuses it. */
  constructor(private readonly models: () => VoiceModels) {}

  async status(): Promise<ModelInstallationStatus> {
    const current = this.download;
    const snapshot = await this.models().status();
    const downloading = snapshot.state === 'downloading' && current === this.download;

    return {
      ...snapshot,
      ...(downloading && current ? { installationId: current.id } : {})
    };
  }

  /** Downloads and verifies the model files; resolves once they are ready. */
  async install(signal?: AbortSignal): Promise<void> {
    const models = this.models();

    await this.exclusive(async () => {
      const id = voiceInstallationIdSchema.parse(crypto.randomUUID());
      const controller = new AbortController();
      const finished = models.install(this.signal(signal, controller.signal));

      this.download = { id, controller, finished };

      try {
        await this.tracked(finished);
      } finally {
        this.download = undefined;
      }
    });
  }

  /** Stops the named download and waits for its partial files to be removed. */
  async cancel(installationId?: VoiceInstallationId): Promise<void> {
    const current = this.download;

    if (!current || (installationId !== undefined && current.id !== installationId)) return;

    current.controller.abort();

    try {
      await current.finished;
    } catch (error) {
      const stopped = failure(error);

      if (stopped.kind === 'cancelled') return;

      throw stopped;
    }

    throw featureErrors.invalidInput('Speech model is already installed');
  }

  async remove(): Promise<void> {
    const models = this.models();

    await this.exclusive(async () => this.tracked(models.remove()));
  }

  /** Runs `work` on the installed files, which stay in place until it has stopped. */
  async use<T>(
    work: (models: VoiceModels, cancellation: AbortSignal) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    const models = this.models();

    return this.exclusive(async () => this.tracked(work(models, this.signal(signal))));
  }

  async close(): Promise<void> {
    this.shutdown.abort();
    await Promise.allSettled([this.cancel(), this.work]);
  }

  private signal(...signals: (AbortSignal | undefined)[]): AbortSignal {
    return AbortSignal.any([
      this.shutdown.signal,
      ...signals.filter((signal) => signal !== undefined)
    ]);
  }

  private async tracked<T>(work: Promise<T>): Promise<T> {
    this.work = work;

    try {
      return await work;
    } finally {
      this.work = undefined;
    }
  }

  /** Runs `work` while no other operation runs; the claim lasts until `work` settles. */
  private async exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.claimed) throw featureErrors.invalidInput('Speech models are in use');

    this.claimed = true;

    try {
      return await work();
    } finally {
      this.claimed = false;
    }
  }
}
