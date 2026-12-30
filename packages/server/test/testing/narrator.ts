import type { TestingModuleBuilder } from '@nestjs/testing';

import { SpeechSynthesisService } from '#core/speech';
import type { SpokenLine, SynthesisInput } from '#core/speech';

import type { SpeechAsset } from '../../src/core/speech/voice-models.types.ts';
import { SupertonicStrategy } from '../../src/voice/strategies/supertonic.strategy.ts';

const sampleRate = 44_100;

/** How long the scripted narrator takes over every line, in seconds. */
export const narratedLineSeconds = 1.5;

const voiceBytes = new Uint8Array([1, 2, 3]);

export const voiceUrl = 'https://example.test/voice.bin';

const voiceAsset: SpeechAsset = {
  filename: 'voice.bin',
  url: voiceUrl,
  size: voiceBytes.length,
  sha256: new Bun.CryptoHasher('sha256').update(voiceBytes).digest('hex')
};

/** Serves the scripted voice's one small file. */
export const serveVoice = () => Promise.resolve(new Response(voiceBytes));

/** Reads every line as a steady tone, and remembers what it was asked to read. */
export class ScriptedNarrator extends SpeechSynthesisService {
  readonly requests: Pick<SynthesisInput, 'lines' | 'language'>[] = [];

  async speak(
    { lines, language }: SynthesisInput,
    _cancellation: AbortSignal
  ): Promise<readonly SpokenLine[]> {
    this.requests.push({ lines, language });

    return lines.map(() => ({
      sampleRate,
      samples: Float32Array.from(
        { length: narratedLineSeconds * sampleRate },
        (_, index) => 0.5 * Math.sin((2 * Math.PI * 440 * index) / sampleRate)
      )
    }));
  }

  /** Replaces the real voice and its 145 MB of files, still installed through the application. */
  readonly configure = (builder: TestingModuleBuilder): void => {
    const strategy = new SupertonicStrategy();

    builder
      .overrideProvider(SupertonicStrategy)
      .useValue({
        directory: strategy.directory,
        assets: [voiceAsset],
        files: (path: (index: number) => string) => strategy.files(() => path(0))
      })
      .overrideProvider(SpeechSynthesisService)
      .useValue(this);
  };
}
