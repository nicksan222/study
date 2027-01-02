import type { Locator } from 'playwright';
import type { TestType } from 'playwright/test';

import { aiSettings } from './ai-settings.ts';
import { creationResponse } from './creation-response.ts';
import { placeCaretAtEnd, selectEditorText } from './editor-selection.ts';
import { elementBoxes } from './element-boxes.ts';
import { transferFile } from './file-transfer.ts';
import { routeLiveReads } from './live-reads.ts';
import type { ExpectScreenshot } from './screenshots.ts';
import { test as harness } from './testing.ts';
import type { Journey } from './testing.ts';
import { videoFile } from './video-file.ts';

/** Freeze just the clock and writer dependent digits after asserting the live diagnostic. */
async function stabilizeReplicaId(
  detail: Locator,
  id: bigint,
  sample: string
): Promise<AsyncDisposable> {
  const swap = (from: string, to: string) =>
    detail.evaluate(
      (element, values) => {
        const node = element.firstChild;

        if (!node?.nodeValue?.endsWith(values.from)) throw new Error('Missing diagnostic ID');

        node.nodeValue = node.nodeValue.slice(0, -values.from.length) + values.to;
      },
      { from, to }
    );

  await swap(String(id), sample);

  return { [Symbol.asyncDispose]: () => swap(sample, String(id)) };
}

/** Direct native registration preserves authored source locations, file filtering and worker scheduling. */
export const test = harness.extend<{
  expectScreenshot: ExpectScreenshot;
  stabilizeReplicaId: typeof stabilizeReplicaId;
  aiSettings: ReturnType<typeof aiSettings>;
  liveReads: Awaited<ReturnType<typeof routeLiveReads>>;
  /** Makes the real server fail reads of one note or subject until the returned owner is disposed. */
  failRowReads: (table: 'notes' | 'projects', id: bigint) => Promise<AsyncDisposable>;
  /** Makes the real server reject workspace preference saves until the returned owner is disposed. */
  rejectWorkspacePreferenceWrites: () => Promise<AsyncDisposable>;
  /** Withholds the receipt after the next real note creation commits. */
  loseCreationResponse: ReturnType<typeof creationResponse>['arm'];
  setVisualViewport: Journey['setVisualViewport'];
  setDevice: Journey['setDevice'];
  setTheme: Journey['setTheme'];
  transferFile: typeof transferFile;
  placeCaretAtEnd: typeof placeCaretAtEnd;
  selectEditorText: typeof selectEditorText;
  elementBoxes: typeof elementBoxes;
  videoFile: typeof videoFile;
}>({
  stabilizeReplicaId: async ({ browserName: _browserName }, provide) => provide(stabilizeReplicaId),
  expectScreenshot: async ({ journey }, provide) => provide(journey.expectScreenshot),
  aiSettings: async ({ journey, app, study }, provide) => provide(aiSettings(journey, app, study)),
  liveReads: async ({ page }, provide) => provide(await routeLiveReads(page)),
  failRowReads: async ({ app }, provide) =>
    provide(async (table, id) => {
      const fault = await app.faults.failRowReads({ table, id });

      return {
        async [Symbol.asyncDispose]() {
          await app.faults.release(fault);
        }
      };
    }),
  rejectWorkspacePreferenceWrites: async ({ app }, provide) =>
    provide(async () => {
      const fault = await app.faults.rejectWorkspacePreferenceWrites();

      return {
        async [Symbol.asyncDispose]() {
          await app.faults.release(fault);
        }
      };
    }),
  loseCreationResponse: async ({ page }, provide) => {
    const creation = creationResponse();

    try {
      await creation.route(page);
      await provide(creation.arm);
    } finally {
      creation.close();
    }
  },
  placeCaretAtEnd: async ({ browserName: _browserName }, provide) => provide(placeCaretAtEnd),
  selectEditorText: async ({ browserName: _browserName }, provide) => provide(selectEditorText),
  elementBoxes: async ({ browserName: _browserName }, provide) => provide(elementBoxes),
  videoFile: async ({ browserName: _browserName }, provide) => provide(videoFile),
  transferFile: async ({ browserName: _browserName }, provide) => provide(transferFile),
  setVisualViewport: async ({ journey }, provide) => provide(journey.setVisualViewport),
  setDevice: async ({ journey }, provide) => provide(journey.setDevice),
  setTheme: async ({ journey }, provide) => provide(journey.setTheme)
});

export type BrowserFixtures =
  typeof test extends TestType<infer TestArgs, infer WorkerArgs> ? TestArgs & WorkerArgs : never;
