import type { BeforeApplicationShutdown } from '@nestjs/common';

import type { VoiceInstallationId } from '../entities/voice-status.entity.ts';
import type { ModelInstallation } from './model-installation.ts';

/** A service that works with one speech model, which the user installs and removes. */
export abstract class ModelOwner implements BeforeApplicationShutdown {
  protected abstract readonly model: ModelInstallation;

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

  /** Waits for the workflows, so a step that uses the model is stopped by its own signal and resumes. */
  async beforeApplicationShutdown(): Promise<void> {
    await this.model.close();
  }
}
