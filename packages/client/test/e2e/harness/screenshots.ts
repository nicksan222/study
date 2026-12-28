import { optionalEnvironment } from '@study/env';
import type { Locator, Page } from 'playwright';
import type { TestInfo } from 'playwright/test';

import { expect } from './assertions.ts';
import { safeName, updateEverything } from './identity.ts';
import { assertSnapshotComparison } from './preflight.ts';
import {
  matchesBaseline,
  matchesHorizontalShift,
  screenshotTolerance,
  withinTolerance
} from './screenshot-comparison.ts';

export function updateAllowed(
  workflow: string,
  name: string,
  env: { readonly E2E_UPDATE?: string; readonly CI?: string } = {
    E2E_UPDATE: optionalEnvironment('E2E_UPDATE'),
    CI: optionalEnvironment('CI')
  }
): boolean {
  if (env.E2E_UPDATE && env.CI) throw new Error('Baseline updates are forbidden in CI');

  return (
    env.E2E_UPDATE === updateEverything ||
    env.E2E_UPDATE === workflow ||
    env.E2E_UPDATE === `${workflow}/${name}`
  );
}

export function requireScreenshots(count: number): void {
  if (!count) throw new Error('Every E2E must complete at least one screenshot');
}

export type ExpectScreenshot = (
  name: string,
  options: {
    /** Hide only values derived from live external clocks after asserting them in readiness. */
    style?: string;
    center?: Locator;
    /** Show the locator as a settled `nearest` reveal does, whatever its owner scroller did earlier. */
    reveal?: Locator;
    /** Anchor the owner scroller at its end when zoom makes centering clamp ambiguously. */
    scrollToEnd?: Locator;
    ready: () => Promise<void>;
    timeoutMs?: number;
    /** Keep intentional focus snapshots; otherwise normalize only passive notebook entry focus. */
    focus?: 'preserve';
  }
) => Promise<void>;

/** Study owns readiness and scoped updates; Playwright owns comparison and diagnostic images. */
export function screenshotAssertions(
  page: Page,
  workflow: string,
  directory: string,
  profile: string,
  info: {
    config: Pick<TestInfo['config'], 'updateSnapshots'>;
    project: Pick<TestInfo['project'], 'ignoreSnapshots'> &
      Partial<Pick<TestInfo['project'], 'outputDir'>>;
  },
  soft = false
) {
  const outputDir = info.project.outputDir;
  const reviewDir =
    optionalEnvironment('E2E_REVIEW') && outputDir
      ? `${outputDir}/review/${safeName(profile)}/${safeName(workflow)}`
      : undefined;
  let count = 0;
  let captureMs = 0;
  const names = new Set<string>();
  const expectScreenshot: ExpectScreenshot = async (
    name,
    { ready, timeoutMs = 30000, focus, center, reveal, scrollToEnd, style }
  ) => {
    safeName(name);

    if (names.has(name)) throw new Error(`Duplicate screenshot: ${name}`);

    names.add(name);
    const updating = updateAllowed(workflow, name);
    const started = performance.now();
    const deadline = Date.now() + Math.min(timeoutMs, 30000);
    let expired = false;
    let stage = 'authored readiness callback';
    const timeout = () => new Error(`Screenshot ${workflow}/${name} timed out during ${stage}`);
    const fence = () => {
      if (expired || Date.now() >= deadline) throw timeout();
    };
    const remaining = () => Math.max(1, deadline - Date.now());
    const capture = (masked = true) => {
      fence();

      return page.screenshot({
        animations: 'disabled',
        caret: 'hide',
        scale: 'css',
        style: masked ? style : undefined,
        timeout: remaining()
      });
    };
    const captureStable = async (first: Buffer) => {
      let previous = first;

      await expect
        .poll(
          async () => {
            const actual = await capture();
            const stable = previous.equals(actual);

            previous = actual;

            return stable;
          },
          { timeout: remaining() }
        )
        .toBe(true);
      fence();

      return previous;
    };
    const updateReference = async (path: string, expected: Buffer | undefined, first?: Buffer) => {
      // Native update mode is run-wide. Check this stable capture before writing its reference.
      const actual = await captureStable(first ?? (await capture()));

      if (expected && matchesBaseline(actual, expected)) return;

      fence();
      await Bun.write(path, actual);
    };
    const matchesReference = async (expected: Buffer, first?: Buffer) => {
      const actual = first ?? (await capture());

      if (withinTolerance(actual, expected)) return true;

      if (!matchesHorizontalShift(actual, expected)) return false;

      return matchesBaseline(await captureStable(actual), expected);
    };
    const captureReview = async () => {
      if (!reviewDir) return;

      const actual = await capture(false);

      fence();
      await Bun.write(`${reviewDir}/${name}.png`, actual);

      return style ? undefined : actual;
    };
    const compareWithPlaywright = async () => {
      fence();
      const snapshotExpect = soft ? expect.soft : expect;
      const stylePath = style ? `${directory}/${name}-capture.css` : undefined;

      if (stylePath && style) await Bun.write(stylePath, style);

      fence();
      await snapshotExpect(page).toHaveScreenshot([profile, workflow, `${name}.png`], {
        timeout: remaining(),
        ...screenshotTolerance,
        stylePath
      });
    };
    const compareOrUpdate = async () => {
      if (process.env.SPIKE_NO_PIXELS) {
        await capture();

        return;
      }

      const path = baselinePath(profile, workflow, name);
      const reference = Bun.file(path);
      const expected = (await reference.exists())
        ? Buffer.from(await reference.arrayBuffer())
        : undefined;

      if (!updating) {
        assertSnapshotComparison(info.config.updateSnapshots, info.project.ignoreSnapshots);
        assertLfsContent(path, expected);
      }

      const first = await captureReview();

      if (updating) return updateReference(path, expected, first);

      if (expected && (await matchesReference(expected, first))) return;

      await compareWithPlaywright();
    };
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        (async () => {
          await ready();
          fence();
          stage = 'font readiness';
          await page.evaluate(async () => {
            await document.fonts.ready;
          });
          fence();
          stage = 'image decoding';
          await page.locator('body').evaluate(async (element) => {
            await Promise.all([...element.querySelectorAll('img')].map((image) => image.decode()));
          });
          fence();

          if (focus !== 'preserve') {
            stage = 'focus normalization';
            const entry = page.locator('.note-index-target[tabindex="-1"]:focus');

            if (await entry.count()) {
              fence();
              await entry.blur({ timeout: remaining() });
            }
          }

          fence();

          stage = 'camera positioning';

          if (center) {
            await center.evaluate(
              (element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }),
              undefined,
              { timeout: remaining() }
            );
          }

          if (reveal) {
            await reveal.evaluate(
              (element) => {
                // A reveal that ran before layout settled can leave the scroller off by a pixel.
                for (let owner = element.parentElement; owner; owner = owner.parentElement)
                  if (owner.scrollHeight > owner.clientHeight) owner.scrollTop = 0;

                element.scrollIntoView({
                  block: 'nearest',
                  inline: 'nearest',
                  behavior: 'instant'
                });
              },
              undefined,
              { timeout: remaining() }
            );
          }

          if (scrollToEnd) {
            fence();
            // Screenshot preparation can finish zoom layout before camera positioning.
            await page.screenshot({
              animations: 'disabled',
              caret: 'hide',
              scale: 'css',
              timeout: remaining()
            });
            fence();
            const layout = await scrollToEnd.evaluate(
              (element) => {
                element.scrollTop = element.scrollHeight;

                return {
                  scrollTop: element.scrollTop,
                  scrollHeight: element.scrollHeight,
                  clientHeight: element.clientHeight,
                  bounds: element.getBoundingClientRect().toJSON(),
                  contentBounds: element.firstElementChild?.getBoundingClientRect().toJSON(),
                  zoom: getComputedStyle(document.documentElement).zoom,
                  viewport: { width: innerWidth, height: innerHeight }
                };
              },
              undefined,
              { timeout: remaining() }
            );

            fence();
            await Bun.write(`${directory}/${name}-layout.json`, JSON.stringify(layout, null, 2));
          }

          fence();
          stage = 'rendering or comparison';
          await compareOrUpdate();
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            expired = true;
            reject(timeout());
          }, remaining());
        })
      ]);

      const run = optionalEnvironment('E2E_UPDATE_RUN');

      if (updating && run) {
        const updateRun = safeName(run);

        // An underscore separates the two kebab-case names without collisions.
        await Bun.write(
          `test-results/updates/${updateRun}/${workflow}_${name}.json`,
          JSON.stringify({ workflow, screenshot: name })
        );
      }

      count++;
    } catch (error) {
      await page
        .screenshot({
          path: `${directory}/${name}-unready.png`,
          animations: 'disabled',
          timeout: 1000
        })
        .catch(() => undefined);

      throw error;
    } finally {
      expired = true;
      clearTimeout(timer);
      captureMs += performance.now() - started;
    }
  };

  return {
    expectScreenshot,
    verify: () => requireScreenshots(count),
    get captureMs() {
      return captureMs;
    }
  };
}

const lfsPointer = Buffer.from('version https://git-lfs');

function assertLfsContent(path: string, expected: Buffer | undefined) {
  if (expected?.subarray(0, lfsPointer.length).equals(lfsPointer))
    throw new Error(
      `${path} is a Git LFS pointer. Install git-lfs, then run \`git lfs install\` and \`git lfs pull\`.`
    );
}

export function baselinePath(profile: string, workflow: string, name: string): string {
  return Bun.fileURLToPath(
    new URL(`../baselines/${profile}/${workflow}/${name}.png`, import.meta.url)
  );
}
