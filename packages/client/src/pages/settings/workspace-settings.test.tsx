import { workspacePreferencesSchema, defaultWorkspacePreferences } from '@study/server/api';
import type { WorkspacePreferences } from '@study/server/api';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type * as WritingSettingsModule from '#client/pages/settings/workspace-settings.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

function createApi() {
  return {
    strategies: vi.fn<() => Promise<unknown[]>>(),
    read: vi.fn<() => Promise<WorkspacePreferences>>(),
    save: vi.fn<(value: WorkspacePreferences) => Promise<WorkspacePreferences>>()
  };
}

let api: ReturnType<typeof createApi>;

let writingSettings: typeof WritingSettingsModule;

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => ({ t: (key: string) => key, count: (key: string) => key })
    }))
  );
  writingSettings = await import('./workspace-settings');
});

test.beforeEach(() => {
  vi.clearAllMocks();
  api.read.mockResolvedValue(defaultWorkspacePreferences);
  api.strategies.mockResolvedValue([
    { id: 'chatgpt', name: 'ChatGPT', supportedInputs: ['text', 'pdf'] }
  ]);
});

const openModels = vi.fn();

function mount(
  { rpcTestTransport, render }: Pick<ClientTestContext, 'rpcTestTransport' | 'render'>,
  ai = false,
  sharing = true
) {
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'settings.workspacePreferences') return api.read();

    if (tag === 'sources.conversionStrategies') return api.strategies();

    if (tag === 'settings.saveWorkspacePreferences') {
      const value = workspacePreferencesSchema.parse(input);

      await api.save(value);

      api.read.mockResolvedValue(value);
      await fixture.notify();

      return {};
    }

    if (tag === 'auth.status') return { signedIn: true, email: null, sharing };

    if (tag === 'auth.providers') return [];

    if (tag === 'settings.llmSettings')
      return { tiny: { provider: 1 }, medium: { provider: 1 }, smart: { provider: 1 } };

    throw new Error(`Unexpected endpoint ${tag}`);
  });

  render(
    ai ? (
      <writingSettings.AiWritingSettings onOpenModels={openModels} />
    ) : (
      <writingSettings.WritingSettings />
    ),
    {
      wrapper: fixture.wrapper
    }
  );

  return fixture;
}

test('retains a rejected numeric draft through recovery and retries the exact value', async ({
  expect
}) => {
  api.save
    .mockRejectedValueOnce(new Error('Save unavailable'))
    .mockImplementationOnce(async (value) => {
      api.read.mockResolvedValue(value);

      return value;
    });
  mount({ rpcTestTransport, render });
  const input = await screen.findByRole('spinbutton', { name: 'WorkspaceAutosave' });

  fireEvent.change(input, { target: { value: '8' } });
  expect(await screen.findByText('SettingUnsavedTitle')).toBeInTheDocument();
  expect(input).toHaveValue(8);
  expect(input).toHaveAttribute('aria-invalid', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'SettingUnsavedRetry' }));
  await waitFor(() => expect(screen.queryByText('SettingUnsavedTitle')).toBeNull());
  expect(input).toHaveAttribute('aria-invalid', 'false');
  expect(input).toHaveValue(8);
  await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2));
  expect(api.save).toHaveBeenNthCalledWith(2, {
    ...defaultWorkspacePreferences,
    autosaveIntervalSeconds: 8
  });
  expect(input).toHaveValue(8);
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

test('saves a switch and reflects the confirmed persisted value', async ({ expect }) => {
  api.save.mockImplementation(async (value) => {
    api.read.mockResolvedValue(value);

    return value;
  });
  mount({ rpcTestTransport, render });
  const toggle = await screen.findByRole('switch', { name: 'WorkspaceSpellcheck' });

  expect(toggle).toBeChecked();
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(api.save).toHaveBeenCalledWith({ ...defaultWorkspacePreferences, spellcheck: false })
  );
  await waitFor(() => expect(toggle).not.toBeChecked());
  expect(screen.queryByRole('status')).toBeNull();
});

test('keeps automatic answers opt-in and persists the confirmed preference', async ({ expect }) => {
  api.save.mockImplementation(async (value) => {
    api.read.mockResolvedValue(value);

    return value;
  });
  mount({ rpcTestTransport, render }, true);
  const toggle = await screen.findByRole('switch', { name: 'WorkspaceAutoAnswerQuestions' });

  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(api.save).toHaveBeenCalledWith({
      ...defaultWorkspacePreferences,
      autoAnswerQuestions: true
    })
  );
  await waitFor(() => expect(toggle).toBeChecked());
});

test('offers manual conversion by default and discovers the available method', async ({
  expect
}) => {
  mount({ rpcTestTransport, render }, true);
  expect(
    await screen.findByRole('combobox', { name: 'WorkspaceConversionMode' })
  ).toHaveTextContent('WorkspaceConversionManual');
  expect(await screen.findByText('ChatGPT')).toBeVisible();
});

test('persists automatic conversion only after an explicit mode selection', async ({ expect }) => {
  api.save.mockImplementation(async (value) => {
    api.read.mockResolvedValue(value);

    return value;
  });
  const user = userEvent.setup();

  mount({ rpcTestTransport, render }, true);
  await user.click(await screen.findByRole('combobox', { name: 'WorkspaceConversionMode' }));
  await user.click(await screen.findByRole('option', { name: 'WorkspaceConversionAutomatic' }));
  await waitFor(() =>
    expect(api.save).toHaveBeenCalledWith({
      ...defaultWorkspacePreferences,
      textConversionMode: 'automatic'
    })
  );
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'WorkspaceConversionMode' })).toHaveTextContent(
      'WorkspaceConversionAutomatic'
    )
  );
});

test('replaces an unavailable saved strategy even when only one method is available', async ({
  expect
}) => {
  api.read.mockResolvedValue({
    ...defaultWorkspacePreferences,
    textConversionStrategy: 'removed'
  });
  api.save.mockImplementation(async (value) => {
    api.read.mockResolvedValue(value);

    return value;
  });
  const user = userEvent.setup();

  mount({ rpcTestTransport, render }, true);
  expect(await screen.findByText('WorkspaceConversionUnavailable')).toBeVisible();
  const select = screen.getByRole('combobox', { name: 'WorkspaceConversionStrategy' });

  expect(select).toBeEnabled();
  await user.click(select);
  await user.click(await screen.findByRole('option', { name: 'ChatGPT' }));
  await waitFor(() =>
    expect(api.save).toHaveBeenCalledWith({
      ...defaultWorkspacePreferences,
      textConversionStrategy: 'chatgpt'
    })
  );
  await waitFor(() =>
    expect(screen.queryByText('WorkspaceConversionUnavailable')).not.toBeInTheDocument()
  );
});

test('recovers strategy discovery through its retry action', async ({ expect }) => {
  api.strategies.mockRejectedValueOnce(new Error('Disconnected'));
  const user = userEvent.setup();

  mount({ rpcTestTransport, render }, true);
  expect(await screen.findByText('WorkspaceSettingsFailed')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('ChatGPT')).toBeVisible();
  expect(api.strategies).toHaveBeenCalledTimes(2);
});

test('says automation needs a provider and leads to the AI models', async ({ expect }) => {
  mount({ rpcTestTransport, render }, true, false);
  expect(await screen.findByText('WorkspaceAiNeedsProvider')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'AiSettingsTitle' }));
  expect(openModels).toHaveBeenCalledOnce();
});
