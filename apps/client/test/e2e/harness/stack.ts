import { Appearance, Language, defaultAppearancePreferences } from '@study/contracts';
import type { AppSettings } from '@study/contracts';
import { createTestApp } from '@study/server/testing';
import type { TestAppOptions } from '@study/server/testing';
import { createTestResources } from '@study/testing/resources';
import { studyRpcProxy } from '@study/tooling/development/rpc-proxy';
import { preview } from 'vite-plus';

import { createChatGptReleasePeer, publicCatalogFetch } from './chatgpt-releases.ts';
import type { ChatGptRelease } from './chatgpt-releases.ts';
import { captureTimestamps } from './profile.ts';

export type JourneySettings = Pick<AppSettings, 'language' | 'appearance' | 'zoomPercent'>;

/** Journeys start onboarded with these settings unless a file overrides some of them. */
export const journeySettings: JourneySettings = {
  language: Language.ENGLISH,
  appearance: Appearance.DARK,
  zoomPercent: 125
};

/** Each test owns a real application, database and preview; disposal follows acquisition order in reverse. */
export async function openWebStack(
  options: Pick<TestAppOptions, 'ai' | 'overrides' | 'speechFetch' | 'modelUpdateNotices'> & {
    chatGptReleases?: readonly ChatGptRelease[];
    firstRun?: boolean;
    useDefaultNoteAppearance?: boolean;
    settings?: Partial<JourneySettings>;
  } = {}
) {
  const { chatGptReleases } = options;
  const chatGpt = chatGptReleases?.length ? createChatGptReleasePeer(chatGptReleases) : undefined;

  await using resources = createTestResources();
  const timestamps = captureTimestamps();
  const app = await createTestApp({
    clock: timestamps.clock,
    modelUpdateNotices: options.modelUpdateNotices ?? false,
    ai: options.ai,
    overrides: options.overrides,
    speechFetch: options.speechFetch,
    fetch: chatGpt?.fetch ?? publicCatalogFetch
  });

  resources.defer(() => app.close());
  const { client } = app;
  const settings = await client.settings.appSettings({});

  if (options.firstRun) {
    if (options.settings && Object.keys(options.settings).length > 0)
      await client.settings.saveAppSettings({ ...settings, ...options.settings });
  } else {
    await client.settings.saveAppSettings({
      ...settings,
      ...journeySettings,
      ...options.settings,
      onboarded: true
    });

    if (!options.useDefaultNoteAppearance)
      await client.settings.saveAppearancePreferences({
        ...defaultAppearancePreferences,
        noteWidth: 'comfortable'
      });
  }

  const web = await preview({
    configFile: Bun.fileURLToPath(new URL('../../../vite.config.ts', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0, strictPort: false, proxy: studyRpcProxy(app.url) }
  });

  resources.manage(web);
  const address = web.httpServer.address();

  if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');

  const owner = resources.move();

  return {
    app,
    rpc: { client, ago: timestamps.ago },
    url: `http://127.0.0.1:${address.port}`,
    selectChatGptRelease: (model: string) => {
      if (!chatGpt) throw new Error('No scripted ChatGPT releases configured');

      return chatGpt.select(app, model);
    },
    [Symbol.asyncDispose]: owner.close
  };
}
