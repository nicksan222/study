import { render, screen } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { LanguageProvider } from '#client/lib/i18n.tsx';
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
