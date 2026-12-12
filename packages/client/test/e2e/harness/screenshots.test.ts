import type { Locator, Page } from 'playwright';
import { test, vi } from 'vite-plus/test';

import { safeName } from './identity.ts';
import { updateAllowed, requireScreenshots } from './screenshots.ts';
import { temporaryArtifacts } from './temporary.ts';

const snapshotPolicy = {
  config: { updateSnapshots: 'none' as const },
  project: { ignoreSnapshots: false }
};

test('screenshot paths and scoped baseline updates fail closed', ({ expect }) => {
  for (const name of ['../escape', '/absolute', '', 'a/b', 'a_b', 'x'.repeat(81)])
    expect(() => safeName(name)).toThrow();

  expect(safeName('editing-middle')).toBe('editing-middle');
  expect(
    updateAllowed('notes-edit-and-reopen', 'editing', {
      E2E_UPDATE: 'notes-edit-and-reopen/editing'
    })
  ).toBe(true);
  expect(
    updateAllowed('home-to-projects', 'editing', { E2E_UPDATE: 'notes-edit-and-reopen/editing' })
  ).toBe(false);
  expect(() =>
    updateAllowed('notes-edit-and-reopen', 'editing', {
      E2E_UPDATE: 'notes-edit-and-reopen',
      CI: 'true'
    })
  ).toThrow();
  expect(() => requireScreenshots(0)).toThrow('screenshot');
  expect(() => requireScreenshots(1)).not.toThrow();
});

test('full updates record each workflow and screenshot pair', async ({
  expect,
  onTestFinished
}) => {
  const { screenshotAssertions } = await import('./screenshots.ts');
  const directory = await temporaryArtifacts({ onTestFinished });
  const page = {
    evaluate: async () => {},
    locator: () => ({ evaluate: async () => {}, count: async () => 0 }),
    screenshot: async () => Buffer.from([])
  } as unknown as Page;

  vi.stubEnv('CI', undefined);
  vi.stubEnv('E2E_UPDATE', '*');
  vi.stubEnv('E2E_UPDATE_RUN', 'contract');
  const write = Bun.write;
  const writes = vi.spyOn(Bun, 'write').mockImplementation(async (path, data) => {
    const markerName = String(path).split('/').pop();

    if (markerName?.endsWith('.json')) return write(`${directory}/${markerName}`, data);

    return 0;
  });

  onTestFinished(() => {
    vi.unstubAllEnvs();
    writes.mockRestore();
  });

  await screenshotAssertions(page, 'notes', directory, 'contract', snapshotPolicy).expectScreenshot(
    'editing-state',
    { ready: async () => {} }
  );
  await screenshotAssertions(
    page,
    'notes-editing',
    directory,
    'contract',
    snapshotPolicy
  ).expectScreenshot('state', { ready: async () => {} });

  const markers = new Bun.Glob('*.json').scanSync({ cwd: directory, absolute: true });

  expect(await Promise.all([...markers].map((path) => Bun.file(path).json()))).toEqual(
    expect.arrayContaining([
      { workflow: 'notes', screenshot: 'editing-state' },
      { workflow: 'notes-editing', screenshot: 'state' }
    ])
  );
});

test('expired screenshot stages cannot resume browser work', async ({ expect, onTestFinished }) => {
  const { screenshotAssertions } = await import('./screenshots.ts');
  const assertions = await import('./assertions.ts');
  const compare = vi.spyOn(assertions, 'expect');
  const write = Bun.write;
  const writes = vi.spyOn(Bun, 'write');

  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.stubEnv('E2E_UPDATE', undefined);
  vi.stubEnv('E2E_REVIEW', '1');
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    compare.mockRestore();
    writes.mockRestore();
  });

  const timeoutMs = 30;

  for (const [stage, diagnostic] of [
    ['ready', 'authored readiness callback'],
    ['fonts', 'font readiness'],
    ['images', 'image decoding'],
    ['focus', 'focus normalization'],
    ['center', 'camera positioning'],
    ['scroll-prep', 'camera positioning'],
    ['scroll-end', 'camera positioning'],
    ['render', 'rendering or comparison'],
    ['capture-style', 'rendering or comparison']
  ]) {
    const delayed = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    const calls: string[] = [];
    const pause = async (name: string) => {
      calls.push(name);

      if (name === stage) {
        reached.resolve();
        await delayed.promise;
      }
    };

    writes.mockImplementation(async (path, data) => {
      if (String(path).endsWith('-capture.css')) {
        await pause('capture-style');

        return 0;
      }

      return write(path, data);
    });
    let captures = 0;
    const page = {
      evaluate: () => pause('fonts'),
      locator: () => ({
        evaluate: () => pause('images'),
        count: async () => {
          await pause('focus');

          return 0;
        }
      }),
      screenshot: async (options: { path?: string }) => {
        if (options.path) calls.push('diagnostic');
        else await pause(captures++ === 0 ? 'scroll-prep' : 'render');

        return Buffer.from([]);
      }
    };
    const directory = await temporaryArtifacts({ onTestFinished });
    const screenshots = screenshotAssertions(
      page as unknown as Page,
      'late',
      directory,
      'contract',
      {
        ...snapshotPolicy,
        project: { ...snapshotPolicy.project, outputDir: directory }
      }
    );
    const pending = screenshots.expectScreenshot(stage, {
      ready: () => pause('ready'),
      center:
        stage === 'center'
          ? ({ evaluate: () => pause('center') } as unknown as Locator)
          : undefined,
      scrollToEnd: {
        evaluate: async () => {
          await pause('scroll-end');

          return { scrollTop: 0 };
        }
      } as unknown as Locator,
      style: stage === 'capture-style' ? 'body { color: red; }' : undefined,
      timeoutMs
    });

    await Promise.race([reached.promise, pending]);
    const rejection = expect(pending).rejects.toThrow(
      new Error(`Screenshot late/${stage} timed out during ${diagnostic}`)
    );

    await vi.advanceTimersByTimeAsync(timeoutMs);
    await rejection;
    expect(screenshots.captureMs).toBeGreaterThan(0);
    const atDeadline = [...calls];

    delayed.resolve();

    // Drain the finite harness continuation after the delayed promise resolves.
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();

    expect(calls).toEqual(atDeadline);
    expect(compare).not.toHaveBeenCalled();
  }
});

test.for([
  { focus: undefined, focusedEntry: false, expected: ['lookup'] },
  { focus: undefined, focusedEntry: true, expected: ['lookup', 'blur'] },
  { focus: 'preserve', focusedEntry: false, expected: [] },
  { focus: 'preserve', focusedEntry: true, expected: [] }
] as const)(
  'capture focus policy with focus=$focus and focusedEntry=$focusedEntry',
  async ({ focus, focusedEntry, expected }, { expect, onTestFinished }) => {
    const { screenshotAssertions } = await import('./screenshots.ts');
    const cameraReached = new Error('camera positioning reached');
    const calls: string[] = [];
    const page = {
      evaluate: async () => {
        calls.push('fonts');
      },
      locator: (selector: string) => ({
        evaluate: async () => {
          calls.push('images');
        },
        count: async () => {
          expect(selector).toBe('.note-index-target[tabindex="-1"]:focus');
          calls.push('lookup');

          return Number(focusedEntry);
        },
        blur: async () => {
          calls.push('blur');
        }
      }),
      screenshot: async () => Buffer.from([])
    };
    const screenshots = screenshotAssertions(
      page as unknown as Page,
      'focus',
      await temporaryArtifacts({ onTestFinished }),
      'contract',
      snapshotPolicy
    );

    await expect(
      screenshots.expectScreenshot('entry', {
        focus,
        center: {
          evaluate: async () => {
            throw cameraReached;
          }
        } as unknown as Locator,
        ready: async () => {
          calls.push('ready');
        }
      })
    ).rejects.toBe(cameraReached);
    expect(calls).toEqual(['ready', 'fonts', 'images', ...expected]);
  }
);

test.for(['all', 'changed'] as const)(
  'comparison rejects a native UI policy changed after fixture creation: %s',
  async (mode, { expect, onTestFinished }) => {
    const { screenshotAssertions } = await import('./screenshots.ts');
    const policy: Parameters<typeof screenshotAssertions>[4] = {
      config: { updateSnapshots: 'none' },
      project: { ignoreSnapshots: false }
    };
    const calls: string[] = [];
    const page = {
      evaluate: async () => {},
      locator: () => ({ evaluate: async () => {}, count: async () => 0 }),
      screenshot: async (options: { path?: string }) => {
        calls.push(options.path ? 'diagnostic' : 'capture');

        return Buffer.from([]);
      }
    };
    const screenshots = screenshotAssertions(
      page as unknown as Page,
      'ui-policy',
      await temporaryArtifacts({ onTestFinished }),
      'contract',
      policy
    );

    policy.config.updateSnapshots = mode;
    await expect(
      screenshots.expectScreenshot('blocked', { ready: async () => {} })
    ).rejects.toThrow('native snapshot overrides are forbidden');
    expect(calls).toEqual(['diagnostic']);
    expect(() => screenshots.verify()).toThrow('screenshot');
  }
);
