import { StudyError } from '@study/server/api';
import { createTestApp } from '@study/server/testing';
import type { speechRecognitionStrategies } from '@study/server/testing';

import { localModelPaths } from './local-model-file.ts';

export type SpeechStrategy = (typeof speechRecognitionStrategies)[number];

function requiredModelDirectory() {
  const directory = Bun.env.STUDY_VOICE_MODELS_DIR;

  if (!directory)
    throw new Error(
      'Set STUDY_VOICE_MODELS_DIR to a directory containing the pinned voice assets.'
    );

  return directory;
}

/** Serves only the strategy's pinned assets from the prepared fixture cache. */
function pinnedAssetFetch(strategy: SpeechStrategy) {
  const modelsDirectory = requiredModelDirectory();
  const { model, assets } = strategy;

  return async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString();
    const candidates = localModelPaths({ id: model.id, assets }, url, modelsDirectory);

    if (!candidates)
      throw new StudyError('invalid_input', `Unexpected voice asset request for ${model.id}`);

    for (const candidate of candidates) {
      const file = Bun.file(candidate);

      if (await file.exists()) return new Response(file);
    }

    throw new StudyError(
      'model_unavailable',
      `Missing pinned asset for ${model.id}. Tried ${candidates.join(', ')}`
    );
  };
}

/** Replaces only asset delivery. Native inference, settings, installation and HTTP RPC stay real. */
export async function openVoiceModel(strategy: SpeechStrategy) {
  const app = await createTestApp({
    speechModelId: strategy.model.id,
    fetch: pinnedAssetFetch(strategy)
  });
  const { client } = app;
  const initial = await client.voice.status({});

  await client.voice.install({});

  const close = async () => {
    try {
      await client.voice.remove({});

      if ((await client.voice.status({})).state !== 'missing')
        throw new Error(`Speech model ${strategy.model.id} remained installed after removal`);
    } finally {
      await app.close();
    }
  };

  return { client, initial, installed: await client.voice.status({}), close };
}

export type VoiceModelFixture = Awaited<ReturnType<typeof openVoiceModel>>;
