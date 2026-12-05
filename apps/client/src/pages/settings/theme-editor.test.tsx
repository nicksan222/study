import { catalogs } from '@study/localization';
import { StudyError } from '@study/server/api';
import type * as UiModule from '@study/ui';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import type * as __StudyMockType0 from '#client/pages/settings/theme-editor.tsx';
import { test } from '#client/test/scenarios.tsx';

import type { AppearanceModel } from './use-page';

let ThemeEditor: typeof __StudyMockType0.ThemeEditor;

let toastManager: typeof UiModule.toastManager;

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('@study/ui', async (load) => {
      const actual = await load<typeof UiModule>();

      return { ...actual, toastManager: { ...actual.toastManager, add: vi.fn() } };
    })
  );
  toastManager = (await import('@study/ui')).toastManager;
  const __studyMockModule0 = await import('./theme-editor');

  ThemeEditor = __studyMockModule0.ThemeEditor;
});

test('requires the deletion phrase before deleting the selected theme and announcing success', async ({
  expect
}) => {
  const remove = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn();
  const model = appearanceModel({ deleteTheme: remove });

  render(
    <ThemeEditor.Delete
      theme={{ version: 1, id: 'ocean', name: 'Ocean' }}
      model={model}
      onClose={close}
    />
  );
  const dialog = await screen.findByRole('alertdialog');
  const confirm = within(dialog).getByRole('button', { name: catalogs.english.DeleteTheme });
  const field = within(dialog).getByRole('textbox');
  const user = userEvent.setup();

  expect(confirm).toBeDisabled();
  await user.type(field, 'wrong');
  expect(confirm).toBeDisabled();
  expect(remove).not.toHaveBeenCalled();
  await user.clear(field);
  await user.type(field, catalogs.english.DeleteConfirmationWord);
  await user.click(confirm);
  await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith('ocean'));
  expect(toastManager.add).toHaveBeenCalledExactlyOnceWith({
    title: catalogs.english.ThemeDeleted,
    type: 'success'
  });
  expect(close).toHaveBeenCalledOnce();
});

function appearanceModel(overrides: Partial<AppearanceModel>): AppearanceModel {
  return {
    loading: false,
    error: false,
    pending: false,
    retry: vi.fn(),
    setPreferences: vi.fn(),
    setZoom: vi.fn(),
    setAppearance: vi.fn(),
    selectTheme: vi.fn(),
    importTheme: vi.fn(),
    saveTheme: vi.fn(),
    deleteTheme: vi.fn(),
    ...overrides
  };
}

test('shows the specific conflict message for a theme ID rejected by the server', async ({
  expect
}) => {
  const failure = new StudyError('invalid_input', 'Private failure details', {
    reason: 'themes.write_conflict'
  });
  const close = vi.fn();
  const model = appearanceModel({ importTheme: vi.fn().mockRejectedValue(failure) });

  render(<ThemeEditor editor={{ type: 'import' }} model={model} onClose={close} />);
  fireEvent.change(await screen.findByRole('textbox', { name: catalogs.english.ThemeJson }), {
    target: { value: '{"version":1,"id":"ocean","name":"Ocean"}' }
  });
  await userEvent.setup().click(screen.getByRole('button', { name: catalogs.english.Save }));

  expect(await screen.findByRole('alert')).toHaveTextContent(catalogs.english.ThemeIdConflict);
  expect(close).not.toHaveBeenCalled();
});
