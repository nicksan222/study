import { act, fireEvent, render, screen } from '@testing-library/react';
import { onTestFinished, vi } from 'vite-plus/test';

import { LanguageProvider } from '#client/lib/i18n.tsx';
import { watchWebInstall } from '#client/lib/web-install.ts';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import { GeneralSettingsView } from './general.view';

function model({ vi }: Pick<ClientTestContext, 'vi'>) {
  return {
    data: { language: 1 as const, appearance: 3 as const, zoomPercent: 125, onboarded: true },
    loading: false,
    pending: false,
    error: false,
    retry: vi.fn(),
    setLanguage: vi.fn()
  };
}

test('labels the language selector and disables it while saving', ({ expect }) => {
  render(<GeneralSettingsView model={{ ...model({ vi }), pending: true }} />);
  expect(screen.getByRole('combobox', { name: 'Language' })).toBeDisabled();
  expect(screen.queryByText('Saving')).toBeNull();
});

test('localizes the preferences and offers retry after a failed load', ({ expect }) => {
  const state = { ...model({ vi }), data: undefined, error: true };

  render(
    <LanguageProvider locale="italian">
      <GeneralSettingsView model={state} />
    </LanguageProvider>
  );
  expect(screen.getByRole('heading', { name: 'Generali' })).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Impossibile');
  expect(screen.getByRole('button', { name: 'Riprova' })).toBeEnabled();
});

function watchInstall(userAgent = 'Chrome/140.0.0.0 Safari/537.36') {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  onTestFinished(watchWebInstall());
}

test('offers installation when the browser does and keeps the outcome', async ({ expect }) => {
  watchInstall();
  render(<GeneralSettingsView model={model({ vi })} />);
  expect(screen.queryByRole('group', { name: 'Install Study on this device' })).toBeNull();

  const prompt = async () => ({ outcome: 'dismissed' });

  act(() => void window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt })));
  expect(screen.getByRole('group', { name: 'Install Study on this device' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Install' }));
  expect(await screen.findByRole('group', { name: 'Study was not installed' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
});

test('tells Safari users that their work stays in the browser', ({ expect }) => {
  watchInstall(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
  );
  render(<GeneralSettingsView model={model({ vi })} />);
  expect(
    screen.getByRole('group', { name: 'Install Study on this device' })
  ).toHaveAccessibleDescription(/Add to Dock\. .*empty library/);
});

test('setup leaves installation to its own step', ({ expect }) => {
  watchInstall('iPhone Safari/604.1');
  render(<GeneralSettingsView model={model({ vi })} showReplay={false} />);
  expect(screen.queryByRole('group', { name: 'Install Study on this device' })).toBeNull();
});
