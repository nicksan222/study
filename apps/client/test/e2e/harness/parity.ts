import { Appearance } from '@study/contracts';
import type { CDPSession, Page } from 'playwright';

import { designBoards } from './design-boards.ts';
import type { ExpectScreenshot } from './screenshots.ts';
import type { JourneySettings } from './stack.ts';

/** Boards that specify a component rather than a whole screen. */
const componentAreas = new Set(['ui', 'components', 'sections']);

/** Tablet and phone boards describe touch devices; every other screen is a desktop window. */
const handheldWidths = new Set([390, 834]);

/** Desktop dialog boards draw the popup centred on a bare canvas; their popup is captured here. */
const desktopWindow = { width: 1440, height: 900 };

/** Journeys titled "Parity …" compare captures with design boards. */
export function parityWorkflow(workflow: string): boolean {
  return workflow.startsWith('parity-');
}

/** Parity journeys render at the designs' 1:1 scale and follow the emulated system theme. */
export const paritySettings = {
  zoomPercent: 100,
  appearance: Appearance.SYSTEM
} as const satisfies Partial<JourneySettings>;

async function dialogWindow(
  page: Page,
  board: string,
  handheld: boolean,
  touch: CDPSession | undefined
) {
  if (handheld || !board.startsWith('Dialog'))
    throw new Error(`Screen board ${board} captures the viewport`);

  if (touch) throw new Error('Capture desktop boards before handheld boards');

  await page.setViewportSize(desktopWindow);
}

/** Baseline name of one board capture: the board itself, with a suffix for the light theme. */
function boardCaptureName(board: string, theme: 'dark' | 'light' = 'dark'): string {
  return theme === 'dark' ? board : `${board}-light`;
}

/**
 * In parity journeys each screenshot name is a design board. Screen boards set the board's
 * viewport (and touch input for tablets and phones) and capture it, except that desktop dialog
 * boards may capture their popup in a desktop window instead; component boards capture
 * their locator target at the current viewport. Boards default to the designs' dark theme.
 */
export function boardScreenshots(
  page: Page,
  expectScreenshot: ExpectScreenshot,
  themeApplied: (theme: 'dark' | 'light') => Promise<void>
): ExpectScreenshot {
  let touch: CDPSession | undefined;

  async function screenViewport(width: number, height: number) {
    const handheld = handheldWidths.has(width);

    // Chromium keeps coarse-pointer media results after touch emulation ends.
    if (touch && !handheld) throw new Error('Capture desktop boards before handheld boards');

    if (handheld && !touch) {
      touch = await page.context().newCDPSession(page);
      await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    }

    await page.setViewportSize({ width, height });
  }

  return async (board, { theme = 'dark', target, ready, ...options }) => {
    if (!Object.hasOwn(designBoards, board)) throw new Error(`Unknown design board: ${board}`);

    const [area, width, height] = designBoards[board as keyof typeof designBoards];
    const component = componentAreas.has(area);

    if (component && target === 'viewport')
      throw new Error(`Component board ${board} needs a locator target`);

    if (!component && target !== 'viewport')
      await dialogWindow(page, board, handheldWidths.has(width), touch);
    else if (!component) await screenViewport(width, height);

    await page.emulateMedia({ colorScheme: theme });
    await expectScreenshot(boardCaptureName(board, theme), {
      ...options,
      target,
      ready: async () => {
        await themeApplied(theme);
        await ready();
      }
    });
  };
}
