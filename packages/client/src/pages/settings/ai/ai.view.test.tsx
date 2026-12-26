import { createLocalization } from '@study/localization';
import { chatGptModelIds, LlmModel } from '@study/server/api';
import type { AvailableModel } from '@study/server/api';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import type * as AiSettingsModule from '#client/pages/settings/ai/ai.view.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type { ModelSettings } from './use-ai-settings';
import type { ProviderModels } from './use-available-models';

let aiSettings: typeof AiSettingsModule;

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => createLocalization('italian')
    }))
  );
  aiSettings = await import('./ai.view');
});

function listing(id: ProviderModels['id'], name: string, models: AvailableModel[]): ProviderModels {
  return { id, name, models, loading: false, failed: false, retry: vi.fn() };
}

function settingsModel({ vi }: Pick<ClientTestContext, 'vi'>): ModelSettings {
  return {
    available: [
      listing(1, 'ChatGPT', [
        { id: chatGptModelIds[LlmModel.LUNA], name: 'GPT-6 Luna' },
        { id: chatGptModelIds[LlmModel.SOL], name: 'GPT-6.1 Sol' }
      ])
    ],
    catalogError: false,
    refreshing: false,
    retryCatalog: vi.fn(),
    suggestions: undefined,
    recommendations: undefined,
    data: {
      status: { signedIn: true, email: 'learner@example.com', sharing: false },
      providers: [],
      settings: { tiny: { provider: 1 }, medium: { provider: 1 }, smart: { provider: 1 } }
    },
    loading: false,
    signInUnsupported: false,
    error: false,
    pending: false,
    cancelling: false,
    attempt: undefined,
    popupBlocked: false,
    retry: vi.fn(),
    start: vi.fn(),
    cancel: vi.fn(),
    signOut: vi.fn(),
    credentialProvider: '1',
    selectCredentialProvider: vi.fn(),
    setSetup: vi.fn(),
    saveApiKey: vi.fn()
  };
}

test('keeps account actions separate from localized model controls without requests', ({
  expect
}) => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const model = settingsModel({ vi });

  const { rerender } = render(<aiSettings.AiAccountSettingsView model={model} />);

  expect(screen.getByText('learner@example.com')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Esci' })).toBeEnabled();
  expect(screen.getByRole('combobox')).toBeInTheDocument();
  rerender(<aiSettings.AiModelSettingsView model={model} />);
  expect(screen.queryByText('learner@example.com')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Esci' })).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /^Attività rapide\s*GPT-6 Luna\s*ChatGPT$/ })
  ).toBeEnabled();
  expect(
    screen.getByRole('button', { name: /^Attività complesse\s*GPT-6\.1 Sol\s*ChatGPT$/ })
  ).toBeEnabled();
  expect(fetch).not.toHaveBeenCalled();
});

function withAnthropic({ vi }: Pick<ClientTestContext, 'vi'>) {
  const model = settingsModel({ vi });

  model.data = {
    status: { signedIn: true, email: null, sharing: false },
    settings: { tiny: { provider: 'anthropic' }, medium: { provider: 1 }, smart: { provider: 1 } },
    providers: [
      {
        id: 'anthropic',
        name: 'Anthropic',
        configured: true
      }
    ]
  };

  model.available = [
    ...model.available,
    listing('anthropic', 'Anthropic', [
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', price: { input: 1, output: 5 } },
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', released: '2026-03' },
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' }
    ])
  ];

  return model;
}

test('credential selection renders exactly one provider dropdown and password input', ({
  expect
}) => {
  const model = withAnthropic({ vi });

  model.credentialProvider = 'anthropic';
  render(<aiSettings.AiAccountSettingsView model={model} />);
  expect(screen.getAllByRole('combobox')).toHaveLength(1);
  expect(screen.getByLabelText('Chiave API')).toHaveAttribute('type', 'password');
});

const open = async (task: RegExp) => {
  await userEvent.click(screen.getByRole('button', { name: task }));

  return screen.findByRole('dialog', { name: 'Scegli i tuoi modelli' });
};

const names = () =>
  within(screen.getByRole('listbox'))
    .getAllByRole('option')
    .map((option) => option.textContent);

test('lists every connected provider with the recommended model first and saves a choice', async ({
  expect
}) => {
  const model = withAnthropic({ vi });

  model.recommendations = [
    {
      tier: 'tiny',
      provider: 'anthropic',
      previousModel: 'claude-haiku-5-5',
      model: 'claude-opus-5-5'
    }
  ];
  render(<aiSettings.AiModelSettingsView model={model} />);
  await open(/Attività rapide/);
  expect(screen.getAllByRole('option')).toHaveLength(5);
  expect(names().filter((name) => name.includes('Consigliato')).length).toBeGreaterThan(0);
  expect(names()[0]).toContain('Consigliato');
  expect(screen.getByRole('option', { name: /Claude Opus 5\.5/ })).toHaveTextContent(
    'Anthropic · Consigliato'
  );
  await userEvent.click(screen.getByRole('option', { name: /Claude Sonnet 5\.5/ }));
  expect(model.setSetup).toHaveBeenCalledExactlyOnceWith('tiny', {
    provider: 'anthropic',
    model: 'claude-sonnet-5-5'
  });
});

test('switching the task inside the popup saves for that task', async ({ expect }) => {
  const model = withAnthropic({ vi });

  render(<aiSettings.AiModelSettingsView model={model} />);
  await open(/Attività rapide/);
  await userEvent.click(screen.getByRole('tab', { name: /Attività complesse/ }));
  await userEvent.click(screen.getByRole('option', { name: /GPT-6 Luna/ }));
  expect(model.setSetup).toHaveBeenCalledExactlyOnceWith('smart', {
    provider: 1,
    model: LlmModel.LUNA
  });
});

test('search and provider filters narrow the models and can be cleared', async ({ expect }) => {
  render(<aiSettings.AiModelSettingsView model={withAnthropic({ vi })} />);
  await open(/Attività rapide/);
  await userEvent.click(screen.getByRole('button', { name: 'Anthropic' }));
  expect(screen.getAllByRole('option')).toHaveLength(3);
  await userEvent.type(screen.getByRole('searchbox', { name: 'Cerca modelli' }), 'luna');
  expect(screen.queryByRole('option')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Mostra tutti i modelli' }));
  expect(screen.getAllByRole('option')).toHaveLength(5);
  expect(screen.getByRole('searchbox', { name: 'Cerca modelli' })).toHaveFocus();
});

test('pointing at a model previews it and leaving returns to the one in use', async ({
  expect
}) => {
  const model = withAnthropic({ vi });

  model.data!.settings.tiny = { provider: 'anthropic', model: 'claude-haiku-5-5' };
  render(<aiSettings.AiModelSettingsView model={model} />);
  const dialog = await open(/Attività rapide/);

  expect(within(dialog).getByText('In uso per le attività rapide')).toBeInTheDocument();
  expect(within(dialog).getByText(/in ingresso/)).toHaveTextContent('1');
  await userEvent.hover(screen.getByRole('option', { name: /Claude Sonnet 5\.5/ }));
  expect(within(dialog).getByText('marzo 2026')).toBeInTheDocument();
  await userEvent.unhover(screen.getByRole('listbox'));
  expect(within(dialog).getByText('In uso per le attività rapide')).toBeInTheDocument();
});

test('a saved model whose provider is not connected stays visible with a warning', async ({
  expect
}) => {
  const model = withAnthropic({ vi });

  model.data!.providers[0]!.configured = false;
  model.data!.settings.tiny = { provider: 'anthropic', model: 'custom-model' };
  model.available = model.available.slice(0, 1);
  render(<aiSettings.AiModelSettingsView model={model} />);
  expect(
    screen.getByRole('button', { name: /custom-model.*Anthropic non è collegato\./s })
  ).toBeEnabled();
  await open(/Attività rapide/);
  expect(screen.queryByRole('option', { name: /custom-model/ })).not.toBeInTheDocument();
  expect(screen.getAllByRole('option')).toHaveLength(2);
});

test('without a connected provider the page and the popup lead to the account page', async ({
  expect
}) => {
  const model = settingsModel({ vi });
  const onConnect = vi.fn();

  model.available = [];
  model.data!.status = { signedIn: false, email: null, sharing: false };
  render(<aiSettings.AiModelSettingsView model={model} onConnect={onConnect} />);
  expect(screen.getByText('Nessun provider collegato')).toBeInTheDocument();
  expect(screen.queryByText('ChatGPT non è collegato.')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Collega un provider' }));
  expect(onConnect).toHaveBeenCalledOnce();

  const dialog = await open(/Attività rapide/);

  expect(within(dialog).getByText('Nessun provider collegato')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Collega un provider' }));
  expect(onConnect).toHaveBeenCalledTimes(2);
});

test('an unlisted ChatGPT model still shows a readable name', ({ expect }) => {
  const model = settingsModel({ vi });

  model.available = [];
  model.data!.status = { signedIn: false, email: null, sharing: false };
  model.data!.settings.tiny = { provider: 1, model: LlmModel.LUNA };
  render(<aiSettings.AiModelSettingsView model={model} />);
  expect(screen.getByRole('button', { name: /^Attività rapide\s*GPT-6 Luna/ })).toBeEnabled();
});

test('one provider failing keeps the others usable and retries alone', async ({ expect }) => {
  const model = withAnthropic({ vi });
  const failed = { ...listing('groq', 'Groq', []), failed: true };

  model.available = [...model.available, failed];
  render(<aiSettings.AiModelSettingsView model={model} />);
  await open(/Attività rapide/);
  expect(screen.getByText('Impossibile caricare i modelli di Groq.')).toBeInTheDocument();
  expect(screen.getAllByRole('option')).toHaveLength(5);
  await userEvent.click(screen.getByRole('button', { name: 'Riprova' }));
  expect(failed.retry).toHaveBeenCalledOnce();
});

test('choices wait while an earlier one is being saved', async ({ expect }) => {
  const model = withAnthropic({ vi });

  model.pending = true;
  render(<aiSettings.AiModelSettingsView model={model} />);
  await open(/Attività rapide/);
  await userEvent.click(screen.getByRole('option', { name: /Claude Opus 5\.5/ }));
  expect(model.setSetup).not.toHaveBeenCalled();
});

test('a failed recommendation refresh can be retried', async ({ expect }) => {
  const model = withAnthropic({ vi });

  model.catalogError = true;
  render(<aiSettings.AiModelSettingsView model={model} />);
  await userEvent.click(screen.getByRole('button', { name: 'Riprova' }));
  expect(model.retryCatalog).toHaveBeenCalledOnce();
});
