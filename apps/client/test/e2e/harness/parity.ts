import { Appearance } from '@study/contracts';
import type { CDPSession, Page } from 'playwright';

import { designBoards } from './design-boards.ts';
import type { ExpectScreenshot } from './screenshots.ts';
import type { JourneySettings } from './stack.ts';

/** Boards that specify a component rather than a whole screen. */
const componentAreas = new Set(['ui', 'components', 'sections']);

/** Tablet and phone boards describe touch devices; every other screen is a desktop window. */
const handheldWidths = new Set([390, 834]);

/** Screen boards narrower than a phone show one desktop panel at the board's height. */
const panelWidth = Math.min(...handheldWidths);

/** Dialog boards specify a dialog over a desktop window rather than the window itself. */
const dialogWidths = new Set([760, 900]);

/** The desktop window that component and dialog boards are drawn in. */
const desktopWindow = { width: 1440, height: 900 };

function locatorBoard(area: string, width: number): boolean {
  return componentAreas.has(area) || dialogWidths.has(width);
}

/** Journeys titled "Parity …" compare captures with design boards. */
export function parityWorkflow(workflow: string): boolean {
  return workflow.startsWith('parity-');
}

/** Parity journeys render at the designs' 1:1 scale and follow the emulated system theme. */
export const paritySettings = {
  zoomPercent: 100,
  appearance: Appearance.SYSTEM
} as const satisfies Partial<JourneySettings>;

/** Baseline name of one board capture: the board itself, with a suffix for the light theme. */
function boardCaptureName(board: string, theme: 'dark' | 'light' = 'dark'): string {
  return theme === 'dark' ? board : `${board}-light`;
}

/**
 * In parity journeys each screenshot name is a design board. Screen boards set the board's
 * viewport (and touch input for tablets and phones) and capture it; panel boards set only the
 * board's height and capture their locator target; component and dialog boards capture their
 * locator target in a desktop window at least the board's height. Boards default to the designs' dark theme.
 */
export function boardScreenshots(
  page: Page,
  expectScreenshot: ExpectScreenshot,
  themeApplied: (theme: 'dark' | 'light') => Promise<void>
): ExpectScreenshot {
  let touch: CDPSession | undefined;

  const panel = async (board: string, height: number, viewport: boolean) => {
    if (viewport) throw new Error(`Panel board ${board} needs a locator target`);

    if (touch) throw new Error('Capture desktop boards before handheld boards');

    await page.setViewportSize({ width: page.viewportSize()?.width ?? 1440, height });
  };

  const screen = async (board: string, width: number, height: number, viewport: boolean) => {
    const handheld = handheldWidths.has(width);

    if (!viewport) {
      if (handheld || !board.startsWith('Dialog'))
        throw new Error(`Screen board ${board} captures the viewport`);

      if (touch) throw new Error('Capture desktop boards before handheld boards');

      await page.setViewportSize(desktopWindow);

      return;
    }

    // Chromium keeps coarse-pointer media results after touch emulation ends.
    if (touch && !handheld) throw new Error('Capture desktop boards before handheld boards');

    if (handheld && !touch) {
      touch = await page.context().newCDPSession(page);
      await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    }

    await page.setViewportSize({ width, height });
  };

  return async (board, { theme = 'dark', target, ready, ...options }) => {
    if (!Object.hasOwn(designBoards, board)) throw new Error(`Unknown design board: ${board}`);

    const [area, width, height] = designBoards[board as keyof typeof designBoards];
    const viewport = target === 'viewport';

    if (locatorBoard(area, width)) {
      if (viewport) throw new Error(`Component or dialog board ${board} needs a locator target`);

      // Components and dialogs are drawn in a desktop window; full-height panels set its height.
      if (!touch)
        await page.setViewportSize({
          width: desktopWindow.width,
          height: Math.max(desktopWindow.height, height)
        });
    } else if (width < panelWidth) await panel(board, height, viewport);
    else await screen(board, width, height, viewport);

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
