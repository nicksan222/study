import sherpa from 'sherpa-onnx-node';

import { serveIsolated } from '#core/isolation/bun';

import type { SpokenLine, SynthesisInput } from '../speech-synthesis.service.ts';

/** The voice that reads both languages most naturally at a pace that can be followed. */
const voice = { sid: 6, numSteps: 8, speed: 1.05 };

serveIsolated(async ({ lines, language, files }: SynthesisInput): Promise<SpokenLine[]> => {
  const synthesizer = new sherpa.OfflineTts({
    model: { supertonic: { ...files }, numThreads: 2, provider: 'cpu' }
  });

  return lines.map((text) => {
    const { samples, sampleRate } = synthesizer.generate({
      text,
      generationConfig: { ...voice, extra: { lang: language } }
    });

    return { samples: new Float32Array(samples), sampleRate };
  });
});
