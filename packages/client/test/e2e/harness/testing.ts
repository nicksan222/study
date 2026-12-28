import { catalogs } from '@study/localization';
import { createAiMock } from '@study/server/testing/ai-mock';
import { createTestResources, testPolicy } from '@study/server/testing/support';
import type { Locator, Page } from 'playwright';

import { expect, testBrowser } from './assertions.ts';
import { captureName, deviceSwitcher, devices, expectedZoomPercent } from './devices.ts';
import type { Device } from './devices.ts';
import { assertCapturePlatform } from './environment.ts';
import { workflowName } from './identity.ts';
import { recordedMicrophoneArgs } from './launch.ts';
import { controlMicrophone } from './microphone.ts';
import { emulateNativeHost } from './native-host.ts';
import type { NativeHost } from './native-host.ts';
import { captureProfile } from './profile.ts';
import { screenshotAssertions, updateAllowed } from './screenshots.ts';
import type { ExpectScreenshot } from './screenshots.ts';
import { openSourcePeer } from './source-fetch.ts';
import { openWebStack } from './stack.ts';
import { createStudyMaterials } from './study-materials.ts';
import { createVoiceMock } from './voice.ts';

type VisualBounds = Partial<Pick<VisualViewport, 'height' | 'width' | 'offsetLeft' | 'offsetTop'>>;

export type Journey = {
  page: Page;
  /**
   * Captures the whole device viewport as `<name>-<device>[-light][-it]` once `ready` passes and
   * the page shows the saved text size.
   */
  expectScreenshot: ExpectScreenshot;
  /** Moves this journey to another device; handheld devices cannot return to the desktop. */
  setDevice: (device: Device) => Promise<void>;
  /** Emulates the system theme, which journeys follow by default. */
  setTheme: (theme: 'dark' | 'light') => Promise<void>;
  setVisualViewport: (bounds: VisualBounds | null, event?: 'resize' | 'scroll') => Promise<void>;
};

type Fixtures = {
  expect: typeof expect;
  study: ReturnType<typeof createStudyMaterials>;
  aiEnabled: boolean;
  modelUpdateNotices: boolean;
  microphoneEnabled: boolean;
  /** Shorts are read by a scripted voice, once the journey has installed it. */
  narratorEnabled: boolean;
  /** Present the native-only settings rows from fixed values; native behaviour is not exercised. */
  nativeHost: NativeHost | undefined;
  microphone: Awaited<ReturnType<typeof createMicrophone>>;
  chatGpt: Pick<NonNullable<Parameters<typeof openWebStack>[0]>, 'chatGptReleases'>;
  selectChatGptRelease: Awaited<ReturnType<typeof openWebStack>>['selectChatGptRelease'];
  ai: ReturnType<typeof createAiMock>;
  app: Awaited<ReturnType<typeof openWebStack>>['app'];
  rpc: Awaited<ReturnType<typeof openWebStack>>['rpc'];
  resources: ReturnType<typeof createTestResources>;
  webStack: Awaited<ReturnType<typeof openWebStack>> & {
    bindMicrophone: (page: Page) => ReturnType<typeof createMicrophone>;
  };
  journey: Journey;
  desktopPage: Page;
  /** The device a journey starts on; see `devices`. */
  device: Device;
  sourcePeer: ReturnType<typeof openSourcePeer>;
  firstRun: boolean;
  useDefaultNoteAppearance: boolean;
};

type WorkerFixtures = {
  /** Launches the browser with the recorded voice sample as its microphone. */
  recordedMicrophone: boolean;
};

/** Playwright owns test/worker lifetimes, browser isolation, traces and failure artifacts. */
export const test = testBrowser.extend<Fixtures, WorkerFixtures>({
  recordedMicrophone: [false, { option: true, scope: 'worker' }],
  launchOptions: [
    async ({ launchOptions, recordedMicrophone }, provide) =>
      provide(
        recordedMicrophone
          ? { ...launchOptions, args: [...(launchOptions.args ?? []), ...recordedMicrophoneArgs] }
          : launchOptions
      ),
    { scope: 'worker' }
  ],
  expect: async ({ browserName: _browserName }, provide) => provide(expect),
  study: async ({ app, ai }, provide) => provide(createStudyMaterials(app, ai)),
  aiEnabled: [false, { option: true }],
  modelUpdateNotices: [false, { option: true }],
  microphoneEnabled: [false, { option: true }],
  narratorEnabled: [false, { option: true }],
  nativeHost: [undefined, { option: true }],
  microphone: async ({ page, webStack }, provide) => {
    await provide(await webStack.bindMicrophone(page));
  },
  chatGpt: [{}, { option: true }],
  selectChatGptRelease: async ({ webStack }, provide) => provide(webStack.selectChatGptRelease),
  ai: async ({ browserName: _browserName }, provide) => {
    using mock = createAiMock();

    await provide(mock);
  },
  app: async ({ webStack }, provide) => provide(webStack.app),
  rpc: async ({ webStack }, provide) => provide(webStack.rpc),
  resources: async ({ browserName: _browserName }, provide) => {
    await using resources = createTestResources();

    await provide(resources);
  },
  device: ['desktop', { option: true }],
  viewport: async ({ device }, provide) => provide(devices[device].viewport),
  hasTouch: async ({ device }, provide) => provide(devices[device].touch),
  isMobile: async ({ device }, provide) => provide(devices[device].touch),
  sourcePeer: async ({ browserName: _browserName }, provide) => {
    await using peer = openSourcePeer();

    await provide(peer);
  },
  firstRun: [false, { option: true }],
  useDefaultNoteAppearance: [false, { option: true }],
  webStack: async (
    {
      ai,
      aiEnabled,
      chatGpt,
      firstRun,
      microphoneEnabled,
      narratorEnabled,
      modelUpdateNotices,
      useDefaultNoteAppearance
    },
    provide
  ) => {
    assertCapturePlatform();
    using voice = microphoneEnabled ? createVoiceMock() : undefined;

    await using stack = await openWebStack({
      ai: aiEnabled ? ai.transport : undefined,
      firstRun,
      modelUpdateNotices,
      narrator: narratorEnabled,
      voice,
      useDefaultNoteAppearance,
      ...chatGpt
    });

    await provide({
      ...stack,
      bindMicrophone: (page) => {
        if (!voice) throw new Error('Enable the microphone fixture with test.use');

        return createMicrophone(page, voice);
      }
    });
  },
  baseURL: async ({ webStack }, provide) => provide(webStack.url),
  context: async ({ context, nativeHost }, provide) => {
    await context.clock.setFixedTime(new Date(captureProfile.wallTime));

    if (nativeHost) await emulateNativeHost(context, nativeHost);

    await provide(context);
  },
  desktopPage: async ({ browser, baseURL }, provide) => {
    await using context = await browser.newContext({ baseURL, isMobile: false, hasTouch: false });

    await context.clock.setFixedTime(new Date(captureProfile.wallTime));
    await provide(await context.newPage());
  },
  journey: async ({ page, device, rpc, browser }, provide, info) => {
    const workflow = workflowName(info.title);
    const switcher = deviceSwitcher(page, device);

    if (devices[device].touch) await switcher.set(device);

    updateAllowed(workflow, 'preflight');
    const screenshots = screenshotAssertions(
      page,
      workflow,
      info.outputPath('captures'),
      'linux-x64-chromium',
      info,
      true
    );

    await info.attach('capture-profile', {
      body: JSON.stringify({ ...captureProfile, workflow, browser: browser.version() }),
      contentType: 'application/json'
    });
    const html = page.locator('html');
    const expectScreenshot: ExpectScreenshot = async (name, options) => {
      switcher.assertViewport(name);
      const { zoomPercent } = await rpc.client.settings.appSettings({});

      await expect(html).toHaveCSS(
        'zoom',
        String(expectedZoomPercent(switcher.current, zoomPercent) / 100),
        { timeout: testPolicy.processStartupTimeout }
      );
      await options.ready();
      const state = await html.evaluate((root: HTMLElement) => ({
        colorScheme: getComputedStyle(root).colorScheme,
        language: root.lang
      }));

      await screenshots.expectScreenshot(captureName(name, switcher.current, state), {
        ...options,
        ready: async () => {}
      });
    };

    await provide({
      page,
      expectScreenshot,
      setDevice: switcher.set,
      setTheme: async (colorScheme) => {
        await page.emulateMedia({ colorScheme });
        // A journey that saved a fixed appearance would otherwise capture the same theme twice.
        await expect(html).toHaveCSS('color-scheme', colorScheme);
      },
      setVisualViewport: (bounds, event = 'resize') =>
        page.evaluate(
          ({ bounds, event }) => {
            // Simulate the visible rectangle produced by a keyboard or pinch on a phone.
            const viewport = window.visualViewport!;

            for (const key of ['height', 'width', 'offsetLeft', 'offsetTop'] as const) {
              const value = bounds?.[key];

              if (value === undefined) Reflect.deleteProperty(viewport, key);
              else Object.defineProperty(viewport, key, { configurable: true, value });
            }

            viewport.dispatchEvent(new Event(event));
          },
          { bounds, event }
        )
    });

    if (info.status === info.expectedStatus) {
      screenshots.verify();
    }
  }
});

type VoiceMock = ReturnType<typeof createVoiceMock>;

type Transcript = string | { error: 'transient' } | { text: string; completeAfterAbort: true };

function expectSegment(voice: VoiceMock, outcome: Transcript) {
  const response = voice.next(typeof outcome === 'string' ? { text: outcome } : outcome, {
    hold: true,
    completeAfterAbort: typeof outcome === 'object' && 'completeAfterAbort' in outcome
  });

  return {
    requested: response.called,
    aborted: response.aborted,
    settled: response.settled,
    withdraw: response.withdraw,
    async deliver() {
      const input = await response.called;

      response.release();

      return input;
    }
  };
}

/** Exposes browser recording and its planned recognizer replies as one fixture. */
async function createMicrophone(page: Page, voice: VoiceMock) {
  const capture = await controlMicrophone(page);

  return {
    model: {
      get downloads() {
        return voice.downloads;
      },
      holdDownload() {
        const download = voice.holdDownload();

        return { requested: download.called, aborted: download.aborted };
      }
    },
    async start<const Plan extends Record<string, Transcript> = Record<never, never>>(
      scope: Page | Locator,
      { segments, holdPermission = false }: { segments?: Plan; holdPermission?: boolean } = {}
    ) {
      const permission = capture.arm();
      const planned: ReturnType<typeof expectSegment>[] = [];
      const planReply = (outcome: Transcript) => {
        const reply = expectSegment(voice, outcome);

        planned.push(reply);

        return reply;
      };
      const withdraw = () => planned.forEach((reply) => reply.withdraw());
      const replies = Object.fromEntries(
        Object.entries(segments ?? {}).map(([name, outcome]) => [name, planReply(outcome)])
      ) as { [Name in keyof Plan]: ReturnType<typeof expectSegment> };
      const { VoiceStart, VoiceStarting, VoiceStop, VoiceCancel } = catalogs.english;
      const finish = scope.getByRole('button', { name: VoiceStop, exact: true });
      const allow = async () => {
        permission.release();
        // The app exposes Finish only after the worklet delivers its first audio frame.
        await finish.waitFor();
      };

      try {
        await scope.getByRole('button', { name: VoiceStart, exact: true }).click();
        await Promise.all([
          permission.requested,
          scope.getByRole('status', { name: VoiceStarting, exact: true }).waitFor()
        ]);

        if (!holdPermission) await allow();
      } catch (error) {
        permission.dispose();
        withdraw();

        throw error;
      }

      return {
        allow,
        segments: replies,
        expectSegment: planReply,
        setElapsed: capture.setElapsed,
        stop: () => finish.click(),
        async cancel() {
          try {
            await scope.getByRole('button', { name: VoiceCancel, exact: true }).click();
          } finally {
            permission.dispose();
            withdraw();
          }
        }
      };
    }
  };
}
