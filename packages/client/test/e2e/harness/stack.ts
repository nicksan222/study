import { setEnvironment } from '@study/env';
import { Appearance, Language, defaultAppearancePreferences } from '@study/server/api';
import type { AppSettings, StudyClient } from '@study/server/api';
import { createTestResources, temporaryDirectory } from '@study/server/testing/support';
import { preview } from 'vite-plus';

import { appUnderTest } from './app.ts';
import { createChatGptReleasePeer, publicCatalogFetch } from './chatgpt-releases.ts';
import type { ChatGptRelease } from './chatgpt-releases.ts';
import { captureProfile, captureTimestamps } from './profile.ts';
import { launchServer, openPeer } from './server-process.ts';
import type { PeerOptions } from './server-process.ts';

type JourneySettings = Pick<AppSettings, 'language' | 'appearance' | 'zoomPercent'>;

/**
 * Journeys start onboarded with these settings unless a file overrides some of them. They follow
 * the emulated system theme, which is dark until a journey calls `setTheme`.
 */
const journeySettings: JourneySettings = {
  language: Language.ENGLISH,
  appearance: Appearance.SYSTEM,
  zoomPercent: 100
};

type StackOptions = Pick<PeerOptions, 'ai' | 'voice'> & {
  modelUpdateNotices?: boolean;
  chatGptReleases?: readonly ChatGptRelease[];
  firstRun?: boolean;
  narrator?: boolean;
  useDefaultNoteAppearance?: boolean;
  settings?: Partial<JourneySettings>;
};

async function configureJourney(client: StudyClient, options: StackOptions) {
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

/** Each journey owns a real application, database and preview. */
export async function openWebStack(options: StackOptions = {}) {
  const { chatGptReleases } = options;
  const chatGpt = chatGptReleases?.length ? createChatGptReleasePeer(chatGptReleases) : undefined;

  await using resources = createTestResources();
  const peer = openPeer({ ...options, fetch: chatGpt?.fetch ?? publicCatalogFetch });

  resources.defer(() => peer.stop(true));
  const directory = await temporaryDirectory();

  resources.defer(() => directory[Symbol.asyncDispose]());
  const launch = {
    databasePath: directory.path + '/study.sqlite',
    peer: peer.url.href,
    wallTime: Date.parse(captureProfile.wallTime),
    modelUpdateNotices: options.modelUpdateNotices ?? false,
    ai: !!options.ai,
    voice: options.voice ? { assets: options.voice.assets } : undefined,
    narrator: options.narrator ?? false
  };
  let app = await launchServer(launch);

  resources.defer(() => app.close());
  const timestamps = captureTimestamps((millis) => app.control.clock.adjust({ millis }));
  const { client } = app;

  await configureJourney(client, options);
  // Journeys run the app under test's own build and configuration against their server.
  setEnvironment('STUDY_SERVER_URL', app.url);
  const web = await preview({
    configFile: `${appUnderTest}/vite.config.ts`,
    preview: { port: 0 }
  });

  resources.manage(web);
  const address = web.httpServer.address();

  if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');

  const owner = resources.move();

  return {
    app: app.control,
    async restart() {
      const port = Number(new URL(app.url).port);
      const controlPort = Number(new URL(app.controlUrl).port);

      await app.close();
      app = await launchServer({ ...launch, port, controlPort });
    },
    rpc: { client, ago: timestamps.ago },
    url: `http://127.0.0.1:${address.port}`,
    selectChatGptRelease: (model: string) => {
      if (!chatGpt) throw new Error('No scripted ChatGPT releases configured');

      return chatGpt.select(app, model);
    },
    [Symbol.asyncDispose]: owner.close
  };
}
