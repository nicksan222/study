import { Test } from '@nestjs/testing';
import { defaultVoiceSettings } from '@study/server/api';
import { CryptoHasher } from 'bun';

import { STUDY_OPTIONS } from '#core/config/config.tokens';
import { HttpFetch } from '#core/http/http-fetch.service';
import type { Fetch } from '#core/http/http-fetch.service';
import { SpeechService } from '#core/speech/speech.service';
import { VoiceModelsService } from '#core/speech/voice-models.service';

import { SettingsService } from '../../settings/settings.service.ts';
import { ParakeetStrategy } from '../strategies/parakeet.strategy.ts';
import { SpeechRecognitionStrategy } from '../strategies/speech-recognition.strategy.ts';
import { VoiceController } from '../voice.controller.ts';
import { VoiceService } from '../voice.service.ts';

export const speechBytes = new Uint8Array([1, 2, 3]);

export const fixtureStrategy = Object.assign(new ParakeetStrategy(), {
  assets: ['speech.gguf', 'vad.gguf'].map((filename) => ({
    filename,
    url: `https://example.test/${filename}`,
    size: speechBytes.length,
    sha256: new CryptoHasher('sha256').update(speechBytes).digest('hex')
  }))
});

interface VoiceTestingOptions {
  readonly databasePath?: string;
  readonly recognize?: SpeechService['transcribe'];
  readonly fetch?: Fetch;
}

const defaultPreferences: Pick<SettingsService, 'voiceSettings'> = {
  voiceSettings: async () => defaultVoiceSettings
};

export async function openVoiceModule({
  databasePath = `/tmp/study-voice-${crypto.randomUUID()}.sqlite`,
  recognize,
  fetch = async () => new Response(speechBytes)
}: VoiceTestingOptions = {}) {
  const builder = Test.createTestingModule({
    controllers: [VoiceController],
    providers: [
      VoiceService,
      SpeechService,
      VoiceModelsService,
      { provide: STUDY_OPTIONS, useValue: { databasePath } },
      { provide: SpeechRecognitionStrategy, useValue: fixtureStrategy },
      { provide: HttpFetch, useValue: { fetch } },
      { provide: SettingsService, useValue: defaultPreferences }
    ]
  });

  if (recognize) builder.overrideProvider(SpeechService).useValue({ transcribe: recognize });

  const module = await builder.compile();

  try {
    await module.init();
  } catch (error) {
    await module.close();

    throw error;
  }

  return { module, databasePath };
}
