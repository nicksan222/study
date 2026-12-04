import { defaultAppearancePreferences } from '@study/contracts';
import { test } from '@study/testing';

import { configureRpcTransport } from '#client/lib/api/index.ts';

import { initializeAppearance } from './appearance';

function createMocks(mock: test.Mock) {
  return { settings: mock.fn(), selected: mock.fn(), themes: mock.fn() };
}

let api: ReturnType<typeof createMocks>;

test.unit.beforeEach(({ mock, rpcTestTransport }) => {
  api = createMocks(mock);
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'settings.appSettings')
      return { language: 1, zoomPercent: 100, onboarded: true, ...(await api.settings(input)) };

    if (tag === 'settings.appearancePreferences') return defaultAppearancePreferences;

    if (tag === 'themes.selectedTheme') return api.selected(input);

    if (tag === 'themes.themes') return api.themes(input);

    throw new Error(tag);
  });

  configureRpcTransport(fixture.transport);
});

let restore: (() => void) | undefined;

test.unit.afterEach(() => restore?.());

test.unit.stable(
  'applies the saved theme and appearance to the document',
  async ({ waitFor, expect }) => {
    api.settings.mockResolvedValue({ appearance: 1 });
    api.selected.mockResolvedValue('ocean');
    api.themes.mockResolvedValue({
      items: [
        {
          version: 1,
          builtin: false,
          id: 'ocean',
          name: 'Ocean',
          light: { sidebar: '#eef5ff' },
          dark: { sidebar: '#101828' }
        }
      ],
      next: null
    });
    restore = initializeAppearance(document);
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue('--sidebar')).toBe('#eef5ff')
    );
    expect(document.documentElement).not.toHaveClass('dark');
  }
);

test.unit.stable(
  'keeps the default dark palette available when the server is unavailable',
  async ({ expect }) => {
    api.settings.mockRejectedValue(new Error('offline'));
    api.selected.mockResolvedValue(null);
    api.themes.mockResolvedValue({ items: [], next: null });
    restore = initializeAppearance(document);
    await Promise.resolve();
    expect(document.documentElement).toHaveClass('dark');
  }
);

test.unit.stable(
  'follows system appearance changes and removes the listener on disposal',
  async ({ vi, waitFor, expect }) => {
    let change: ((event: { matches: boolean }) => void) | undefined;
    const remove = vi.fn();

    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      media: '(prefers-color-scheme: dark)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: () => true,
      addEventListener: (_name: string, listener: unknown) => {
        change = listener as typeof change;
      },
      removeEventListener: remove
    });
    api.settings.mockResolvedValue({ appearance: 3 });
    api.selected.mockResolvedValue(null);
    api.themes.mockResolvedValue({ items: [], next: null });
    restore = initializeAppearance(document);
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'));
    await waitFor(() => expect(change).toBeDefined());
    change?.({ matches: false });
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'));
    restore();
    restore = undefined;
    expect(remove).toHaveBeenCalledWith('change', expect.any(Function));
  }
);

test.unit.stable(
  'skips an active navigation snapshot before changing root zoom',
  async ({ vi, expect, waitFor }) => {
    let cancel: () => void = () => {};
    const ready = new Promise<void>((_, reject) => {
      cancel = () => reject(new DOMException('Skipped', 'AbortError'));
    });
    const skipTransition = vi.fn(() => {
      expect(document.documentElement.style.zoom).not.toBe('125%');
      cancel();
    });

    Object.defineProperty(document, 'activeViewTransition', {
      configurable: true,
      value: { skipTransition, ready }
    });
    api.settings.mockResolvedValue({ appearance: 2, zoomPercent: 125 });
    api.selected.mockResolvedValue(null);
    api.themes.mockResolvedValue({ items: [], next: null });

    try {
      restore = initializeAppearance(document);
      await waitFor(() => expect(document.documentElement.style.zoom).toBe('125%'));
      expect(skipTransition).toHaveBeenCalledOnce();
    } finally {
      Reflect.deleteProperty(document, 'activeViewTransition');
    }
  }
);

test.unit.stable(
  'preserves saved zoom on a narrow screen with a fine pointer',
  async ({ vi, expect, waitFor }) => {
    const original = window.matchMedia.bind(window);

    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const media = original(query);

      const matches = query.split(',').some((branch) => {
        const maxWidth = /\(max-width: (\d+)px\)/.exec(branch)?.[1];

        return (
          maxWidth !== undefined && 620 <= Number(maxWidth) && !branch.includes('pointer: coarse')
        );
      });

      return { ...media, matches };
    });
    api.settings.mockResolvedValue({ appearance: 2, zoomPercent: 150 });
    api.selected.mockResolvedValue(null);
    api.themes.mockResolvedValue({ items: [], next: null });
    restore = initializeAppearance(document);

    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue('--glass-opacity')).not.toBe('')
    );
    expect(document.documentElement.style.zoom).toBe('150%');
  }
);

test.unit.stable(
  'keeps mobile at default scale and restores the saved desktop zoom after resizing',
  async ({ vi, expect, waitFor }) => {
    let phone = true;
    let viewportChanged: (() => void) | undefined;
    const original = window.matchMedia.bind(window);

    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const media = original(query);

      if (query.includes('pointer: coarse'))
        return {
          ...media,
          get matches() {
            return phone;
          },
          addEventListener: (_event: string, listener: unknown) => {
            viewportChanged = listener as () => void;
          },
          removeEventListener: vi.fn()
        };

      return media;
    });
    api.settings.mockResolvedValue({ appearance: 2, zoomPercent: 150 });
    api.selected.mockResolvedValue(null);
    api.themes.mockResolvedValue({ items: [], next: null });
    restore = initializeAppearance(document);

    await waitFor(() => expect(document.documentElement.style.zoom).toBe('100%'));
    phone = false;
    viewportChanged?.();
    expect(document.documentElement.style.zoom).toBe('150%');
    phone = true;
    viewportChanged?.();
    expect(document.documentElement.style.zoom).toBe('100%');
  }
);
