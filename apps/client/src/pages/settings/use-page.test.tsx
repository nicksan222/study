import { projectIdSchema, defaultAppearancePreferences } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type * as __StudyMockType0 from '#client/pages/settings/use-page.ts';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

function createRouter() {
  return { scope: {} as { project?: string }, navigate: vi.fn() };
}

let router: ReturnType<typeof createRouter>;

function createApi() {
  return { load: vi.fn(), save: vi.fn(), select: vi.fn() };
}

let api: ReturnType<typeof createApi>;

let useAppearance: typeof __StudyMockType0.useAppearance;

let usePage: typeof __StudyMockType0.usePage;

test.beforeEach(async ({ moduleMocks }) => {
  router = createRouter();
  api = createApi();
  moduleMocks.use(
    vi.doMock('@tanstack/react-router', () => ({
      useSearch: () => router.scope,
      useNavigate: () => router.navigate
    }))
  );
  moduleMocks.use(vi.doMock('#client/lib/appearance.ts', () => ({ applyAppearance: vi.fn() })));
  const __studyMockModule0 = await import('./use-page');

  useAppearance = __studyMockModule0.useAppearance;
  usePage = __studyMockModule0.usePage;
});

function setup<T>(
  { rpcTestTransport, renderHook }: Pick<ClientTestContext, 'rpcTestTransport' | 'renderHook'>,
  hook: () => T
) {
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'settings.appSettings') return (await api.load()).settings;

    if (tag === 'settings.appearancePreferences') return defaultAppearancePreferences;

    if (tag === 'themes.selectedTheme') return (await api.load()).selected;

    if (tag === 'themes.list') return { items: (await api.load()).themes, next: null };

    if (tag === 'settings.saveAppSettings') return api.save(input);

    if (tag === 'themes.select') return api.select(input);

    throw new Error(tag);
  });

  return renderHook(hook, { wrapper: fixture.wrapper });
}

test('persists system appearance as a partial change and reloads committed data', async ({
  expect
}) => {
  const settings = { appearance: 2, language: 2, zoomPercent: 125, onboarded: true };

  api.load.mockResolvedValue({ settings, selected: null, themes: [] });
  api.save.mockResolvedValue({});
  const { result } = setup({ rpcTestTransport, renderHook }, useAppearance);

  await waitFor(() => expect(result.current.loading).toBe(false));

  act(() => result.current.setAppearance('system'));
  await waitFor(() => expect(api.save).toHaveBeenCalledWith({ ...settings, appearance: 3 }));
});

test('keeps the saved selection and exposes recovery when a mutation fails', async ({ expect }) => {
  api.load.mockResolvedValue({
    settings: { appearance: 2, language: 2, zoomPercent: 100, onboarded: true },
    selected: 'ocean',
    themes: []
  });
  api.select.mockRejectedValue(new Error('offline'));
  const { result } = setup({ rpcTestTransport, renderHook }, useAppearance);

  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.selectTheme('iris'));
  await waitFor(() => expect(result.current.error).toBe(true));
  expect(result.current.data?.selected).toBe('ocean');
});

test.for([
  [undefined, projectIdSchema.parse(41n), projectIdSchema.parse(41n), true] as const,
  ['41', undefined, projectIdSchema.parse(41n), true] as const,
  [undefined, projectIdSchema.parse(41n), projectIdSchema.parse(42n), false] as const,
  [undefined, undefined, projectIdSchema.parse(41n), false] as const
])(
  'redirects only when deleting the resolved workspace or URL subject (%s, %s, %s)',
  ([scope, workspace, deleted, redirect], { expect }) => {
    router.scope = scope ? { project: scope } : {};
    router.navigate.mockClear();
    const { result } = setup({ rpcTestTransport, renderHook }, () =>
      usePage(undefined, 'projects', workspace)
    );

    act(() => result.current.onProjectDeleted(deleted));

    if (redirect)
      expect(router.navigate).toHaveBeenCalledWith({ to: '/notes', search: {}, replace: true });
    else expect(router.navigate).not.toHaveBeenCalled();
  }
);

test('clears a deleted stale URL subject without leaving the resolved note', ({ expect }) => {
  router.scope = { project: '41' };
  router.navigate.mockClear();
  const { result } = setup({ rpcTestTransport, renderHook }, () =>
    usePage(undefined, 'projects', projectIdSchema.parse(42n))
  );

  act(() => result.current.onProjectDeleted(projectIdSchema.parse(41n)));
  expect(router.navigate).toHaveBeenCalledExactlyOnceWith({
    to: '.',
    search: expect.any(Function),
    replace: true
  });
  const search = router.navigate.mock.calls[0]![0].search;

  expect(search({ project: '41', version: '9' })).toEqual({ project: undefined, version: '9' });
});
