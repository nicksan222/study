import { Injectable } from '@nestjs/common';

import type { VoiceModel } from '../entities/voice-status.entity.ts';
import { huggingFaceAsset } from '../support/hugging-face-asset.ts';
import type { Dictation, SpeechRecognitionStrategy } from './speech-recognition.strategy.ts';

/** Parakeet TDT v3 with a Silero silence detector; it detects Italian and English itself. */
@Injectable()
export class ParakeetStrategy implements SpeechRecognitionStrategy {
  readonly model: VoiceModel = {
    id: 'parakeet-tdt-v3',
    name: 'Parakeet TDT 0.6B v3',
    languageDetection: 'automatic',
    languages: [
      'bg',
      'hr',
      'cs',
      'da',
      'nl',
      'en',
      'et',
      'fi',
      'fr',
      'de',
      'el',
      'hu',
      'it',
      'lv',
      'lt',
      'mt',
      'pl',
      'pt',
      'ro',
      'ru',
      'sk',
      'sl',
      'es',
      'sv',
      'uk'
    ]
  };

  readonly assets = [
    huggingFaceAsset(
      'handy-computer/parakeet-tdt-0.6b-v3-gguf',
      '85ac09ea12fc4b1112fa76810059364bc6adc9de',
      'parakeet-tdt-0.6b-v3-Q8_0.gguf',
      739_508_576,
      '5859f77944efcd8eafa23a6350731960b2b55b2203df51f319665c807d802cc7'
    ),
    huggingFaceAsset(
      'handy-computer/silero-vad-v6.2-gguf',
      '97bbd75179f535e4708bccdf61e9278b8b60dfc7',
      'silero-vad-v6.2-F32.gguf',
      1_241_056,
      '0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6'
    )
  ];

  input({ samples, filterSilence, denoise }: Dictation, assetPath: (index: number) => string) {
    return { samples, modelPath: assetPath(0), vadPath: assetPath(1), filterSilence, denoise };
  }
}
