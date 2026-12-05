import { Test } from '@nestjs/testing';
import { defaultVoiceSettings } from '@study/contracts';
import { CryptoHasher } from 'bun';

import { STUDY_OPTIONS } from '../../core/config/config.tokens.ts';
import { SpeechService } from '../../core/speech/speech.service.ts';
import { SPEECH_FETCH, VoiceModelsService } from '../../core/speech/voice-models.service.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import { parakeetStrategy } from '../strategies/parakeet.strategy.ts';
import { VoiceController } from '../voice.controller.ts';
import { SPEECH_RECOGNITION, VoiceService } from '../voice.service.ts';

export const speechBytes = new Uint8Array([1, 2, 3]);

export const fixtureStrategy = {
  ...parakeetStrategy,
  assets: ['speech.gguf', 'vad.gguf'].map((filename) => ({
    filename,
    url: `https://example.test/${filename}`,
    size: speechBytes.length,
    sha256: new CryptoHasher('sha256').update(speechBytes).digest('hex')
  }))
};

interface VoiceTestingOptions {
  readonly databasePath?: string;
  readonly recognize?: SpeechService['transcribe'];
  readonly speechFetch?: (url: string, init?: RequestInit) => Promise<Response>;
}

const defaultPreferences: Pick<SettingsService, 'voiceSettings'> = {
  voiceSettings: () => defaultVoiceSettings
};

export async function openVoiceModule({
  databasePath = `/tmp/study-voice-${crypto.randomUUID()}.sqlite`,
  recognize,
  speechFetch = async () => new Response(speechBytes)
}: VoiceTestingOptions = {}) {
  const builder = Test.createTestingModule({
    controllers: [VoiceController],
    providers: [
      VoiceService,
      SpeechService,
      VoiceModelsService,
      { provide: STUDY_OPTIONS, useValue: { databasePath } },
      { provide: SPEECH_RECOGNITION, useValue: fixtureStrategy },
      { provide: SPEECH_FETCH, useValue: speechFetch },
      { provide: SettingsService, useValue: defaultPreferences }
    ]
  });

  if (recognize) builder.overrideProvider(SpeechService).useValue({ transcribe: recognize });

  const module = await builder.compile();

  await module.init();

  return { module, databasePath };
}
