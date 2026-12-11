/** Explicitly provisions the native test matrix with integrity-checked production model assets. */
import { prepareSpeechFixture, speechRecognitionStrategies } from '@study/server/testing';
import { $ } from 'bun';

import { withFixtureCacheLock } from './cache-lock.ts';

const directory = Bun.env.STUDY_VOICE_MODELS_DIR;

if (!directory) throw new Error('Set STUDY_VOICE_MODELS_DIR to the recognition fixture cache.');

for (const { model, assets } of speechRecognitionStrategies) {
  const root = `${directory}/${model.id}`;

  await $`mkdir -p ${root}`.quiet();

  try {
    await withFixtureCacheLock(`${root}/.prepare.lock`, () => prepareSpeechFixture(root, assets));
  } catch (cause) {
    throw new Error(`Could not prepare speech fixtures for ${model.id}`, { cause });
  }
}
