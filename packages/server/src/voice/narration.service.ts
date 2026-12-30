import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';
import { SpeechSynthesisService, VoiceModelsService } from '#core/speech';
import type { SpokenLine, SpokenLanguage } from '#core/speech';

import type { ModelInstallationStatus } from './entities/voice-status.entity.ts';
import * as featureErrors from './errors.ts';
import { SupertonicStrategy } from './strategies/supertonic.strategy.ts';
import { ModelInstallation } from './support/model-installation.ts';
import { ModelOwner } from './support/model-owner.ts';
import { speakable } from './support/speakable.ts';
import { withinTime } from './support/time-limit.ts';

/**
 * Reading that has not finished in this time is stopped. A line takes a few seconds on a slow
 * computer, so only a voice that hangs gets here.
 */
const narrationLimitMs = (lines: number) => 60_000 + lines * 20_000;

/** How long a line that cannot be read stays on screen. */
const SILENT_SECONDS = 1.5;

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

  /**
   * One recording for each line, or nothing while no voice is installed or when no line is in a
   * script the voice reads. Among others, such a line is a short silence.
   */
  async narrate(
    lines: readonly string[],
    language: SpokenLanguage,
    signal: AbortSignal
  ): Promise<readonly SpokenLine[] | undefined> {
    const texts = lines.map((line) => speakable(line, language));
    const readable = texts.filter((text) => text !== '');

    // A download holds the model for minutes; the text is not read rather than made to wait.
    if (readable.length === 0 || !(await this.ready())) return undefined;

    const spoken = await this.model.use(async (models, cancellation) => {
      // It may have been removed between the question above and this claim.
      if (!(await this.ready())) return undefined;

      const files = this.strategy.files((index) => models.path(index));

      return withinTime(
        narrationLimitMs(readable.length),
        cancellation,
        async (stop) => this.synthesis.speak({ lines: readable, language, files }, stop),
        featureErrors.narrationTimedOut
      );
    }, signal);

    return spoken && withSilences(texts, spoken);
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

/** Puts a silence where a text was empty and so was not read. */
function withSilences(texts: readonly string[], spoken: readonly SpokenLine[]): SpokenLine[] {
  const { sampleRate } = spoken[0]!;
  const silence = { sampleRate, samples: new Float32Array(SILENT_SECONDS * sampleRate) };
  const recordings = spoken.values();

  return texts.map((text) => (text === '' ? silence : recordings.next().value!));
}
