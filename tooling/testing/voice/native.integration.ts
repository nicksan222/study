import { MAX_DICTATION_SAMPLES } from '@study/server/api';
import { denoisePcm, speechRecognitionStrategies } from '@study/server/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { optionalEnvironment } from '../environment.ts';
import { voiceSamplePcm, voiceSamples } from '../fixtures/voice/samples.ts';
import { openVoiceModel } from './model-fixture.ts';
import type { VoiceModelFixture } from './model-fixture.ts';
import { loadRegressionClips } from './parakeet-regression.ts';
import { normalize, pcm16 } from './scoring.ts';

function wordErrors(expected: string[], actual: string[]) {
  let row = Array.from({ length: actual.length + 1 }, (_, index) => index);

  for (let left = 0; left < expected.length; left++) {
    const next = [left + 1];

    for (let right = 0; right < actual.length; right++) {
      next.push(
        Math.min(
          next[right]! + 1,
          row[right + 1]! + 1,
          row[right]! + Number(expected[left] !== actual[right])
        )
      );
    }

    row = next;
  }

  return row[actual.length]!;
}

/** Repeatable low-frequency room hum with a small broadband component. */
function withRoomNoise(pcm: Float32Array) {
  const rms = Math.sqrt(pcm.reduce((sum, sample) => sum + sample * sample, 0) / pcm.length);
  let seed = 12345;
  let previous = 0;

  return Float32Array.from(pcm, (sample, index) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    previous = 0.6 * previous + 0.4 * ((seed / 4294967296) * 2 - 1);

    const background =
      0.6 * Math.sin((index * Math.PI) / 100) +
      0.3 * Math.sin((index * Math.PI) / 60) +
      0.5 * previous;

    return sample + background * rms * 0.45;
  });
}

test('RNNoise attenuates room noise before real speech', async () => {
  const speech = await voiceSamplePcm('en_us_0165');
  const noiseLeadIn = 16_000;
  const input = new Float32Array(noiseLeadIn + speech.length);

  input.set(speech, noiseLeadIn);

  const noisy = withRoomNoise(input);
  const filtered = await denoisePcm(noisy);
  // Measure the second half of the lead-in after the filter has adapted.
  const noiseEnergy = (pcm: Float32Array) =>
    pcm.subarray(noiseLeadIn / 2, noiseLeadIn).reduce((sum, sample) => sum + sample ** 2, 0);

  expect(noiseEnergy(filtered) / noiseEnergy(noisy)).toBeLessThanOrEqual(0.75);
});

const recognitionScenarios = [
  { name: 'clean with silence filtering', filterSilence: true, denoise: false, noisy: false },
  { name: 'clean without preprocessing', filterSilence: false, denoise: false, noisy: false },
  { name: 'room noise without preprocessing', filterSilence: false, denoise: false, noisy: true },
  { name: 'room noise with noise reduction', filterSilence: false, denoise: true, noisy: true }
] as const;

type Recording = (typeof voiceSamples)[number];

function scoreTranscript(recording: Recording, text: string) {
  const expected = normalize(recording.reference);
  const actual = normalize(text);
  const errors = wordErrors(expected, actual);
  const diagnosis = `Expected “${recording.reference}”, received “${text}” (${errors}/${expected.length} word errors)`;

  expect(actual, diagnosis).not.toHaveLength(0);

  return { errors, diagnosis };
}

const regressionDirectory = optionalEnvironment('STUDY_VOICE_REGRESSION_DIRECTORY');

for (const strategy of speechRecognitionStrategies) {
  const { model } = strategy;

  describe(`Speech recognition with ${model.id}`, { concurrent: false }, () => {
    const compatible = voiceSamples.filter(({ language }) => model.languages.includes(language));
    let recognizer: VoiceModelFixture;

    beforeAll(async () => {
      recognizer = await openVoiceModel(strategy);
    });
    afterAll(() => recognizer?.close());

    test(`installs and covers ${compatible.length} of ${voiceSamples.length} recordings`, () => {
      expect(
        compatible.length,
        `Add a recording in a language supported by ${model.id}`
      ).toBeGreaterThan(0);
      expect(recognizer.initial).toMatchObject({ modelId: model.id, state: 'missing' });
      expect(recognizer.initial.models).toEqual(
        speechRecognitionStrategies.map(({ model }) => model)
      );
      expect(recognizer.installed.state).toBe('ready');
    });

    for (const { name, filterSilence, denoise, noisy } of recognitionScenarios)
      test.for(compatible)(`$id ($language) · ${name}`, async (recording) => {
        const { client } = recognizer;
        const pcm = await voiceSamplePcm(recording.id);

        await client.settings.saveVoiceSettings({ filterSilence, denoise });
        const { text } = await client.voice.transcribe({
          samples: pcm16(noisy ? withRoomNoise(pcm) : pcm)
        });

        const { errors, diagnosis } = scoreTranscript(recording, text);

        expect(errors, diagnosis).toBeLessThanOrEqual(recording.maximumWordErrors);
      });

    test('transcribes a maximum-length segment', async () => {
      const recording = compatible[0];

      if (!recording) throw new Error(`No compatible recordings for ${model.id}`);

      const samples = pcm16(await voiceSamplePcm(recording.id));
      const padding = Array<number>(MAX_DICTATION_SAMPLES - samples.length).fill(0);
      const { client } = recognizer;

      await client.settings.saveVoiceSettings({ filterSilence: false, denoise: false });
      const { text } = await client.voice.transcribe({ samples: samples.concat(padding) });

      const { errors, diagnosis } = scoreTranscript(recording, text);

      expect(errors, diagnosis).toBeLessThanOrEqual(recording.maximumWordErrors);
    });

    test('filters an all-silence segment', async () => {
      const { client } = recognizer;

      await client.settings.saveVoiceSettings({ filterSilence: true, denoise: false });
      expect(await client.voice.transcribe({ samples: Array(32_000).fill(0) })).toEqual({
        text: ''
      });
    });

    test.skipIf(model.id !== 'parakeet-tdt-v3' || !regressionDirectory)(
      'preserves full text at the reported mel-frame boundaries',
      async () => {
        if (!regressionDirectory)
          throw new Error('Missing directory for the Parakeet regression clips');

        const clips = await loadRegressionClips(regressionDirectory);
        const { client } = recognizer;

        // Preserve the tested frame count by leaving silence filtering disabled.
        await client.settings.saveVoiceSettings({ filterSilence: false, denoise: false });

        for (const { pcm, ...clip } of clips) {
          expect(pcm.length, clip.name).toBe(clip.samples);

          for (const trim of [0, 1]) {
            const { text } = await client.voice.transcribe({
              samples: pcm16(pcm.subarray(0, pcm.length - trim))
            });

            expect(normalize(text), `${clip.name}, ${trim} samples trimmed`).toEqual(
              normalize(clip.reference)
            );
          }
        }
      }
    );
  });
}
