import sherpa from 'sherpa-onnx-node';

import { serveIsolated } from '#core/isolation/bun';

import type { SpokenLine, SynthesisInput } from '../speech-synthesis.types.ts';

/** The voice that reads both languages most naturally at a pace that can be followed. */
const voice = { sid: 6, numSteps: 8, speed: 1.05 };

async function synthesize({ lines, language, files }: SynthesisInput): Promise<SpokenLine[]> {
  const synthesizer = new sherpa.OfflineTts({
    model: { supertonic: { ...files }, numThreads: 2, provider: 'cpu' }
  });

  const spoken: SpokenLine[] = [];

  // Reading off the main thread lets this process notice that the server is gone, and end.
  for (const text of lines) {
    const { samples, sampleRate } = await synthesizer.generateAsync({
      text,
      generationConfig: { ...voice, extra: { lang: language } }
    });

    spoken.push({ samples: new Float32Array(samples), sampleRate });
  }

  return spoken;
}

/** Importing the library already loaded its native code; only a missing part is left to notice. */
async function probe(): Promise<void> {
  if (!sherpa.version) throw new Error('The speech library did not load');
}

serveIsolated(synthesize, probe);
