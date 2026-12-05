import { Appearance, Language, defaultAppearancePreferences } from '@study/contracts';
import type { AppSettings, StudyClient } from '@study/contracts';
import type { createAiMock } from '@study/testing';
import { createTestResources, temporaryDirectory } from '@study/testing/resources';
import { studyRpcProxy } from '@study/tooling/development/rpc-proxy';
import { preview } from 'vite-plus';

import { openApplicationPeer } from './application-peer.ts';
import { launchApplication } from './application-process.ts';
import { createChatGptReleasePeer, publicCatalogFetch } from './chatgpt-releases.ts';
import type { ChatGptRelease } from './chatgpt-releases.ts';
import { captureProfile, captureTimestamps } from './profile.ts';
import type { createVoiceMock } from './voice.ts';

export type JourneySettings = Pick<AppSettings, 'language' | 'appearance' | 'zoomPercent'>;

/** Journeys start onboarded with these settings unless a file overrides some of them. */
export const journeySettings: JourneySettings = {
  language: Language.ENGLISH,
  appearance: Appearance.DARK,
  zoomPercent: 125
};

type WebStackOptions = {
  ai?: ReturnType<typeof createAiMock>['transport'];
  voice?: ReturnType<typeof createVoiceMock>;
  modelUpdateNotices?: boolean;
  chatGptReleases?: readonly ChatGptRelease[];
  firstRun?: boolean;
  useDefaultNoteAppearance?: boolean;
  settings?: Partial<JourneySettings>;
};

async function initializeSettings(client: StudyClient, options: WebStackOptions) {
  const settings = await client.settings.appSettings({});

  if (options.firstRun) {
    if (options.settings && Object.keys(options.settings).length > 0)
      await client.settings.saveAppSettings({ ...settings, ...options.settings });

    return;
  }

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

/** Each test owns a real application, database and preview; disposal follows acquisition order in reverse. */
export async function openWebStack(options: WebStackOptions = {}) {
  const { chatGptReleases } = options;
  const chatGpt = chatGptReleases?.length ? createChatGptReleasePeer(chatGptReleases) : undefined;

  await using resources = createTestResources();
  const directory = await temporaryDirectory();

  resources.defer(() => directory[Symbol.asyncDispose]());
  const peer = resources.manage(
    openApplicationPeer(options.ai, options.voice, chatGpt?.fetch ?? publicCatalogFetch)
  );
  const launch = {
    databasePath: `${directory.path}/study.sqlite`,
    peer: peer.url,
    wallTime: Date.parse(captureProfile.wallTime),
    modelUpdateNotices: options.modelUpdateNotices ?? false,
    ai: Boolean(options.ai),
    voice: options.voice && { assets: options.voice.assets }
  };
  let app = await resources.acquire(() => launchApplication(launch));
  const { client } = app;
  const timestamps = captureTimestamps((millis) => app.control.clock.adjust({ millis }));

  await initializeSettings(client, options);

  const web = await preview({
    configFile: Bun.fileURLToPath(new URL('../../../vite.config.ts', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0, strictPort: false, proxy: studyRpcProxy(app.url) }
  });

  resources.manage(web);
  const address = web.httpServer.address();

  if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');

  const owner = resources.move();

  return {
    get control() {
      return app.control;
    },
    async restart() {
      const port = Number(new URL(app.url).port);

      await app.close();
      app = await owner.acquire(() => launchApplication({ ...launch, port }));
    },
    rpc: { client, ago: timestamps.ago },
    url: `http://127.0.0.1:${address.port}`,
    selectChatGptRelease: (model: string) => {
      if (!chatGpt) throw new Error('No scripted ChatGPT releases configured');

      return chatGpt.select(client, app.control, model);
    },
    [Symbol.asyncDispose]: owner.close
  };
}
