import { catalogs } from '@study/localization';
import { StudyError } from '@study/server/api';
import type { AppSettings } from '@study/server/api';
import { vi } from 'vite-plus/test';

import { client } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useGeneralSettings } from '#client/pages/settings/general/use-general.ts';
import { test } from '#client/test/scenarios.tsx';

test('RPC fixture values and handlers replace each other', async ({ rpc, expect }) => {
  const settings: AppSettings = { language: 2, appearance: 3, zoomPercent: 125, onboarded: true };
  const updated = { ...settings, zoomPercent: 150 };

  rpc.given({ 'settings.appSettings': settings });
  await expect(client.settings.appSettings({})).resolves.toEqual(settings);
  rpc.handle({ 'settings.appSettings': () => updated });
  await expect(client.settings.appSettings({})).resolves.toEqual(updated);
  rpc.given({ 'settings.appSettings': settings });
  await expect(client.settings.appSettings({})).resolves.toEqual(settings);
});

test.for(['before opening', 'during opening'] as const)(
  'closed page starters release setup %s',
  async (phase, { page, rpc, expect }) => {
    const opening = phase === 'during opening' ? page.open('/notes') : undefined;
    const closing = page.close();

    await expect(opening ?? page.open('/notes')).rejects.toThrow(ReferenceError);
    await closing;
    expect(rpc.activeSubscriptions()).toBe(0);
    expect(page.screen.queryByRole('main')).not.toBeInTheDocument();
  }
);

test.for(['alias', 'url'] as const)(
  'callback module mocks resolve client targets through %s',
  async (source, { moduleMocks, expect }) => {
    const readiness = vi.fn(() => 'ready');

    moduleMocks.use(
      vi.doMock(
        source === 'alias'
          ? '#client/lib/ai-readiness.ts'
          : Bun.fileURLToPath(URL.parse('../lib/ai-readiness.ts', import.meta.url)!),
        () => ({ useAiReadiness: readiness })
      )
    );
    const { useAiReadiness } = await import('../lib/ai-readiness.ts');

    expect(useAiReadiness).toBe(readiness);
  }
);

test.extend('locale', 'italian')(
  'React starters provide RPC, localization, hook rendering and planned failure recovery',
  async ({ react, rpc, expect }) => {
    const settings: AppSettings = { language: 2, appearance: 3, zoomPercent: 125, onboarded: true };

    rpc.given({ 'settings.appSettings': settings });
    let fail = true;

    rpc.handle({
      'settings.saveAppSettings': (input) => {
        if (fail) {
          fail = false;

          throw new StudyError('transient', 'Offline');
        }

        rpc.given({ 'settings.appSettings': input });

        return {};
      }
    });
    const view = react.renderHook(() => ({
      model: useGeneralSettings(),
      locale: useI18n().locale
    }));

    await react.waitFor(() => expect(view.result.current.model.data).toEqual(settings));
    react.act(() => view.result.current.model.setLanguage('english'));
    await react.waitFor(() => expect(view.result.current.model.error).toBe(true));
    expect(view.result.current.locale).toBe('italian');
    react.act(() => view.result.current.model.setLanguage('english'));
    await react.waitFor(() => expect(view.result.current.locale).toBe('english'));
    expect(view.result.current.model.data?.zoomPercent).toBe(125);
  }
);

test('React starters restore the default locale and have no prior subscriptions', ({
  react,
  rpc,
  expect
}) => {
  expect(rpc.activeSubscriptions()).toBe(0);
  const view = react.renderHook(
    ({ value }: { value: number }) => ({ locale: useI18n().locale, value }),
    { initialProps: { value: 1 } }
  );

  view.rerender({ value: 2 });
  expect(view.result.current.value).toBe(2);
  expect(view.result.current.locale).toBe('english');
  expect(react.screen.queryByRole('button')).not.toBeInTheDocument();
});

test('page starters open the real route with default RPC snapshots and accept live updates', async ({
  page,
  rpc,
  expect
}) => {
  const view = await page.open('/notes');

  expect(await page.screen.findByRole('heading', { name: catalogs.english.Notes })).toBeVisible();
  expect(view.router.state.location.pathname).toBe('/notes');
  await rpc.update({
    'settings.appSettings': {
      language: 2,
      appearance: 3,
      zoomPercent: 100,
      onboarded: true
    }
  });
  expect(await page.screen.findByRole('heading', { name: catalogs.italian.Notes })).toBeVisible();
});

test('closing a page releases its router history and RPC subscriptions', async ({
  page,
  rpc,
  expect
}) => {
  const view = await page.open('/notes');

  await page.screen.findByRole('heading', { name: catalogs.english.Notes });
  const destroy = vi.spyOn(view.router.history, 'destroy');

  await page.close();
  expect(destroy).toHaveBeenCalledOnce();
  expect(rpc.activeSubscriptions()).toBe(0);
});
