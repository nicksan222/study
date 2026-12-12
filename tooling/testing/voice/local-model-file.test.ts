import { test } from 'vite-plus/test';

import { localModelPaths } from './local-model-file.ts';

const model = {
  id: 'speech-model',
  assets: [
    { filename: 'speech.gguf', url: 'https://voice.invalid/pinned/revision/speech.gguf' },
    { filename: 'vad.gguf', url: 'https://voice.invalid/another/revision/vad.gguf' }
  ]
};

test('native voice fixtures use registered assets', ({ expect }) => {
  const directory = '/tmp/Study models';

  for (const asset of model.assets)
    expect(localModelPaths(model, asset.url, directory)).toEqual([
      `${directory}/${model.id}/ready/${asset.filename}`,
      `${directory}/${asset.filename}`
    ]);

  expect(
    localModelPaths(model, 'https://voice.invalid/unpinned/speech.gguf', directory)
  ).toBeUndefined();
});
