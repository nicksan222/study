import { catalogs } from '@study/localization';
import { testPolicy, createAiMock } from '@study/testing';
import { createBrowserTestApi, testBrowser } from '@study/testing/playwright';
import { expect } from '@study/testing/playwright';
import { createTestResources } from '@study/testing/resources';
import type { Locator, Page } from 'playwright';

import { boardScreenshots, boardSettings, boardWorkflow } from './board-captures.ts';
import { creationResponse } from './creation-response.ts';
import { assertCapturePlatform } from './environment.ts';
import { titleSlug, workflowName } from './identity.ts';
import { controlMicrophone } from './microphone.ts';
import { emulateNativeHost } from './native-host.ts';
import type { NativeHost } from './native-host.ts';
import { captureProfile } from './profile.ts';
import { screenshotAssertions, updateAllowed } from './screenshots.ts';
import type { ExpectScreenshot } from './screenshots.ts';
import { openSourcePeer } from './source-fetch.ts';
import { journeySettings, openWebStack } from './stack.ts';
import { createStudyMaterials } from './study-materials.ts';
import { createVoiceMock } from './voice.ts';

type VisualBounds = Partial<Pick<VisualViewport, 'height' | 'width' | 'offsetLeft' | 'offsetTop'>>;

export type Journey = {
  page: Page;
  expectScreenshot: ExpectScreenshot;
  /** Lets the real server commit the next note creation while the page never receives the reply. */
  loseCreationResponse: ReturnType<typeof creationResponse>['arm'];
  setVisualViewport: (bounds: VisualBounds | null, event?: 'resize' | 'scroll') => Promise<void>;
};

type Fixtures = {
  expect: typeof expect;
  study: ReturnType<typeof createStudyMaterials>;
  aiEnabled: boolean;
  modelUpdateNotices: boolean;
  microphoneEnabled: boolean;
  /** Present the native-only settings rows from fixed values; native behaviour is not exercised. */
  nativeHost: NativeHost | undefined;
  microphone: Awaited<ReturnType<typeof createMicrophone>>;
  chatGpt: Pick<NonNullable<Parameters<typeof openWebStack>[0]>, 'chatGptReleases'>;
  selectChatGptRelease: Awaited<ReturnType<typeof openWebStack>>['selectChatGptRelease'];
  ai: ReturnType<typeof createAiMock>;
  control: Awaited<ReturnType<typeof openWebStack>>['control'];
  rpc: Awaited<ReturnType<typeof openWebStack>>['rpc'];
  resources: ReturnType<typeof createTestResources>;
  webStack: Awaited<ReturnType<typeof openWebStack>> & {
    bindMicrophone: (page: Page) => ReturnType<typeof createMicrophone>;
  };
  journey: Journey;
  desktopPage: Page;
  /** Baseline directory name; overrides the one derived from the title. */
  captureWorkflow: string;
  /** Whether this test compares captures with design boards. */
  boardCaptures: boolean;
  sourcePeer: ReturnType<typeof openSourcePeer>;
  firstRun: boolean;
  useDefaultNoteAppearance: boolean;
};

/** Playwright owns test/worker lifetimes, browser isolation, traces and failure artifacts. */
const testHarness = testBrowser.extend<Fixtures>({
  expect: async ({ browserName: _browserName }, provide) => provide(expect),
  study: async ({ control, ai }, provide) => provide(createStudyMaterials(control, ai)),
  aiEnabled: [false, { option: true }],
  modelUpdateNotices: [false, { option: true }],
  microphoneEnabled: [false, { option: true }],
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
  control: async ({ webStack }, provide) => provide(webStack.control),
  rpc: async ({ webStack }, provide) => provide(webStack.rpc),
  resources: async ({ browserName: _browserName }, provide) => {
    await using resources = createTestResources();

    await provide(resources);
  },
  captureWorkflow: ['', { option: true }],
  boardCaptures: async ({ captureWorkflow }, provide, info) =>
    provide(boardWorkflow(captureWorkflow || titleSlug(info.title))),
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
      modelUpdateNotices,
      boardCaptures,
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
      voice,
      useDefaultNoteAppearance,
      settings: boardCaptures ? boardSettings : {},
      ...chatGpt
    });

    await provide({
      ...stack,
      get control() {
        return stack.control;
      },
      bindMicrophone: (page) => {
        if (!voice) throw new Error('Enable the microphone fixture with test.browser.use');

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
  journey: async ({ page, captureWorkflow, boardCaptures, browser }, provide, info) => {
    const workflow = captureWorkflow || workflowName(info.title);
    const settings = { ...journeySettings, ...(boardCaptures ? boardSettings : {}) };
    const creation = creationResponse();

    await creation.route(page);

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
    const expectScreenshot: ExpectScreenshot = (name, options) => {
      if (options.theme && !boardCaptures)
        throw new Error('Only board journeys choose a board theme');

      return screenshots.expectScreenshot(name, {
        ...options,
        ready: async () => {
          await expect(page.locator('html')).toHaveCSS(
            'zoom',
            String((options.zoomPercent ?? settings.zoomPercent) / 100),
            { timeout: testPolicy.processStartupTimeout }
          );
          await options.ready();
        }
      });
    };

    await provide({
      page,
      loseCreationResponse: creation.arm,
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
        ),
      expectScreenshot: boardCaptures
        ? boardScreenshots(page, expectScreenshot, (theme) =>
            expect(page.locator('html')).toHaveCSS('color-scheme', theme)
          )
        : expectScreenshot
    });

    creation.close();

    if (info.status === info.expectedStatus) {
      screenshots.verify();
    }
  }
});

/** Focused browser harness cases use the same environment and classification APIs. */
export const test = { browser: createBrowserTestApi(testHarness) };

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
