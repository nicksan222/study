import { expect, test } from 'vite-plus/test';

import { ParakeetStrategy } from './parakeet.strategy.ts';

const parakeetStrategy = new ParakeetStrategy();

test('maps installed model paths and independent preprocessing preferences to recognition input', () => {
  const assetPath = (index: number) => `/voice/ready/${parakeetStrategy.assets[index]!.filename}`;
  const input = parakeetStrategy.input(
    { samples: [0, -8192], filterSilence: false, denoise: true },
    assetPath
  );

  expect(input).toEqual({
    samples: [0, -8192],
    modelPath: '/voice/ready/parakeet-tdt-0.6b-v3-Q8_0.gguf',
    vadPath: '/voice/ready/silero-vad-v6.2-F32.gguf',
    filterSilence: false,
    denoise: true
  });
});
