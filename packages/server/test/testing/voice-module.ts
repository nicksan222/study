import { Test } from '@nestjs/testing';
import { defaultVoiceSettings } from '@study/server/api';

import { STUDY_OPTIONS } from '#core/config';
import { sha256 } from '#core/crypto';
import { HttpFetch } from '#core/http';
import type { Fetch } from '#core/http';
import { SpeechService, SpeechSynthesisService, VoiceModelsService } from '#core/speech';
import {
  BunSpeechService,
  BunSpeechSynthesisService,
  BunVoiceModelsService
} from '#core/speech/bun';
import { SettingsService } from '#settings';

import { NarrationService } from '../../src/voice/narration.service.ts';
import { ParakeetStrategy } from '../../src/voice/strategies/parakeet.strategy.ts';
import { SpeechRecognitionStrategy } from '../../src/voice/strategies/speech-recognition.strategy.ts';
import { SupertonicStrategy } from '../../src/voice/strategies/supertonic.strategy.ts';
import { VoiceController } from '../../src/voice/voice.controller.ts';
import { VoiceService } from '../../src/voice/voice.service.ts';

export const speechBytes = new Uint8Array([1, 2, 3]);

export const fixtureStrategy = Object.assign(new ParakeetStrategy(), {
  assets: ['speech.gguf', 'vad.gguf'].map((filename) => ({
    filename,
    url: `https://example.test/${filename}`,
    size: speechBytes.length,
    sha256: sha256().update(speechBytes).digest('hex')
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
      NarrationService,
      SupertonicStrategy,
      { provide: SpeechSynthesisService, useClass: BunSpeechSynthesisService },
      { provide: SpeechService, useClass: BunSpeechService },
      { provide: VoiceModelsService, useClass: BunVoiceModelsService },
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
