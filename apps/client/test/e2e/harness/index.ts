import { createBrowserTestApi } from '@study/testing/playwright';

import { creationResponse } from './creation-response.ts';
import { placeCaretAtEnd, selectEditorText } from './editor-selection.ts';
import { transferFile } from './file-transfer.ts';
import { routeLiveReads } from './live-reads.ts';
import type { ExpectScreenshot } from './screenshots.ts';
import { test as harness } from './testing.ts';
import type { Journey } from './testing.ts';

/** Direct native registration preserves authored source locations, file filtering and worker scheduling. */
const testE2e = harness.browser.stable.extend<{
  expectScreenshot: ExpectScreenshot;
  liveReads: Awaited<ReturnType<typeof routeLiveReads>>;
  /** Makes the real server fail reads of one note or subject until the returned owner is disposed. */
  failRowReads: (table: 'notes' | 'projects', id: bigint) => Promise<AsyncDisposable>;
  /** Makes the real server reject workspace preference saves until the returned owner is disposed. */
  rejectWorkspacePreferenceWrites: () => Promise<AsyncDisposable>;
  /** Withholds the receipt after the next real note creation commits. */
  loseCreationResponse: ReturnType<typeof creationResponse>['arm'];
  setVisualViewport: Journey['setVisualViewport'];
  transferFile: typeof transferFile;
  placeCaretAtEnd: typeof placeCaretAtEnd;
  selectEditorText: typeof selectEditorText;
}>({
  expectScreenshot: async ({ journey }, provide) => provide(journey.expectScreenshot),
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
  transferFile: async ({ browserName: _browserName }, provide) => provide(transferFile),
  setVisualViewport: async ({ journey }, provide) => provide(journey.setVisualViewport)
});

/** Application journeys acquire the full real stack through their classified registration. */
export const test = { browser: createBrowserTestApi(testE2e) };
