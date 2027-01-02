import { catalogs, createLocalization } from '@study/localization';
import {
  apiKeyInputSchema,
  chatGptModelIds,
  LlmModel,
  saveModelTierSchema,
  StudyError
} from '@study/server/api';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { onTestFinished, vi } from 'vite-plus/test';

import type { Backend } from '#client/lib/api/backend.ts';
import type * as Api from '#client/lib/api/index.ts';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type * as Host from '#client/lib/host.ts';
import { signInCallbackChannel } from '#client/lib/sign-in-callback.ts';
import type * as AiSettingsModule from '#client/pages/settings/ai/index.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

function createRuntime() {
  return { native: false, origin: 'http://localhost:5173', openUrl: vi.fn() };
}

let runtime: ReturnType<typeof createRuntime>;

function createOperations() {
  return {
    loadAiSettings: vi.fn(),
    readModelCatalog: vi.fn(() => ({ models: {}, recommendations: [] })),
    refreshModelCatalog: vi.fn(),
    startChatGptSignIn: vi.fn(),
    receiveSignInCallback: vi.fn(),
    finishChatGptSignIn: vi.fn(),
    cancelChatGptSignIn: vi.fn(),
    signOutChatGpt: vi.fn(),
    saveAiSettings: vi.fn(),
    saveProviderApiKey: vi.fn()
  };
}

let operations: ReturnType<typeof createOperations>;

let aiSettings: typeof AiSettingsModule;

let api: typeof Api;

test.beforeEach(async ({ moduleMocks }) => {
  runtime = createRuntime();
  operations = createOperations();
  moduleMocks.use(
    vi.doMock('#client/lib/host.ts', async (importOriginal) => {
      const host = await importOriginal<typeof Host>();

      return {
        ...host,
        signInOptions: (provider) => host.signInOptions(provider, runtime.origin),
        prepareSignInBrowser: (receive) =>
          runtime.native
            ? {
                open: async (url: string) => {
                  await runtime.openUrl(url);

                  return true;
                },
                close: () => {}
              }
            : host.prepareSignInBrowser(receive)
      } satisfies typeof Host;
    })
  );
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => createLocalization('english')
    }))
  );
  aiSettings = await import('./index');
  api = await import('#client/lib/api/index.ts');
});

test.beforeEach(() => {
  runtime.native = false;
  runtime.openUrl.mockReset().mockResolvedValue(undefined);
});

const settings = {
  tiny: { provider: 1, model: 1 },
  medium: { provider: 1, model: 1 },
  smart: { provider: 1, model: 2 }
} as const;

function mount(
  { vi, rpcTestTransport, render }: Pick<ClientTestContext, 'vi' | 'rpcTestTransport' | 'render'>,
  Section: ComponentType = aiSettings.AiAccountSettings,
  signInReturn: Backend['signInReturn'] = 'server'
) {
  vi.mocked(operations.loadAiSettings).mockResolvedValue({
    settings,
    providers: [],
    status: { signedIn: Section === aiSettings.AiSettings, email: null, sharing: true }
  });
  const reads = {
    'auth.status': async () => (await operations.loadAiSettings()).status,
    'auth.providers': async () => (await operations.loadAiSettings()).providers,
    'settings.availableModels': () => ({
      models: [
        { id: chatGptModelIds[LlmModel.LUNA], name: 'GPT-6 Luna' },
        { id: chatGptModelIds[LlmModel.SOL], name: 'GPT-6.1 Sol' }
      ]
    }),
    'settings.modelCatalog': operations.readModelCatalog,
    'settings.refreshModelCatalog': () =>
      operations.refreshModelCatalog() ?? { apiAvailable: true, chatAvailable: true },
    'settings.llmSettings': async () => (await operations.loadAiSettings()).settings
  };
  const fixture = rpcTestTransport(async (tag, input) => {
    if (Object.hasOwn(reads, tag)) return reads[tag as keyof typeof reads]();

    if (tag === 'auth.startSignIn') return operations.startChatGptSignIn(input);

    if (tag === 'auth.receiveSignInCallback') return operations.receiveSignInCallback(input);

    if (tag === 'auth.finishSignIn') {
      const value = await operations.finishChatGptSignIn(
        (input as { attemptId: string }).attemptId
      );

      await fixture.notify();

      return value;
    }

    if (tag === 'auth.cancelSignIn')
      return operations.cancelChatGptSignIn((input as { attemptId: string }).attemptId);

    if (tag === 'auth.signOut') return operations.signOutChatGpt();

    if (tag === 'settings.saveModelTier')
      return operations.saveAiSettings(saveModelTierSchema.parse(input));

    if (tag === 'auth.saveApiKey')
      return operations.saveProviderApiKey(apiKeyInputSchema.parse(input));

    throw new Error(tag);
  });

  onTestFinished(
    api.connectBackend({
      link: fixture.transport,
      speech: 'server',
      signInReturn,
      library: 'server'
    })
  );

  return render(<Section />, { wrapper: fixture.wrapper });
}

test('refreshes the catalog each time the page opens with a connected provider', async ({
  expect
}) => {
  const context = { vi, rpcTestTransport, render };
  const account = mount(context, aiSettings.AiAccountSettings);

  await screen.findByRole('button', { name: catalogs.english.AiSettingsSignIn });
  expect(operations.readModelCatalog).not.toHaveBeenCalled();
  account.unmount();
  const view = mount(context, aiSettings.AiSettings);

  await waitFor(() => expect(operations.refreshModelCatalog).toHaveBeenCalledTimes(1));
  view.unmount();
  mount(context, aiSettings.AiSettings);
  await waitFor(() => expect(operations.refreshModelCatalog).toHaveBeenCalledTimes(2));
});

test('reports a provider catalog failure and retries without disabling model choices', async ({
  expect
}) => {
  operations.refreshModelCatalog.mockReturnValueOnce({
    apiAvailable: false,
    chatAvailable: true
  });
  mount({ vi, rpcTestTransport, render }, aiSettings.AiSettings);

  await screen.findByText(catalogs.english.AiSettingsCatalogFailed);
  expect(
    screen.getByRole('button', { name: new RegExp(catalogs.english.AiSettingsMedium) })
  ).toBeEnabled();
  await userEvent.click(screen.getByRole('button', { name: catalogs.english.Retry }));
  expect(operations.refreshModelCatalog).toHaveBeenCalledTimes(2);
});

test('a configuration that cannot be read is not reported as a failed update', async ({
  expect
}) => {
  vi.mocked(operations.loadAiSettings).mockRejectedValueOnce(new Error('Unavailable'));
  mount({ vi, rpcTestTransport, render }, aiSettings.AiSettings);

  expect(await screen.findByText(catalogs.english.AiReadinessUnavailable)).toBeVisible();
  expect(screen.queryByText(catalogs.english.AiSettingsFailed)).not.toBeInTheDocument();
});

test('a change that cannot be saved is reported as a failed update', async ({ expect }) => {
  vi.mocked(operations.saveAiSettings).mockRejectedValue(new Error('Unavailable'));
  mount({ vi, rpcTestTransport, render }, aiSettings.AiSettings);
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole('button', { name: new RegExp(catalogs.english.AiSettingsMedium) })
  );
  await user.click(await screen.findByRole('option', { name: /GPT-6\.1 Sol/ }));
  // The open model picker repeats the status of the page beneath it.
  expect(await screen.findAllByText(catalogs.english.AiSettingsFailed)).not.toHaveLength(0);
  expect(screen.queryByText(catalogs.english.AiReadinessUnavailable)).not.toBeInTheDocument();
});

test('saves a canonical model change while preserving the other tiers', async ({ expect }) => {
  vi.mocked(operations.saveAiSettings).mockResolvedValue({});
  mount({ vi, rpcTestTransport, render }, aiSettings.AiSettings);
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole('button', { name: new RegExp(catalogs.english.AiSettingsMedium) })
  );
  await user.click(await screen.findByRole('option', { name: /GPT-6\.1 Sol/ }));
  await waitFor(() =>
    expect(operations.saveAiSettings).toHaveBeenCalledWith({
      tier: 'medium',
      setup: { provider: 1, model: 2 }
    })
  );
  expect(operations.startChatGptSignIn).not.toHaveBeenCalled();
});

function browserWindow({ vi }: Pick<ClientTestContext, 'vi'>) {
  const popup = {
    location: { replace: vi.fn() },
    close: vi.fn(),
    closed: false,
    opener: window
  };
  const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);

  return { popup, open };
}

const signInAttemptId = 'eeb65470-011f-45a1-95b7-2357dd211532';

function pendingSignIn({ vi }: Pick<ClientTestContext, 'vi'>) {
  vi.mocked(operations.startChatGptSignIn).mockResolvedValue({
    url: 'https://auth.openai.com/test',
    attemptId: signInAttemptId
  });
  vi.mocked(operations.finishChatGptSignIn).mockImplementation(
    (_id, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })
  );
  vi.mocked(operations.cancelChatGptSignIn).mockResolvedValue(true);
}

test('opens ChatGPT immediately and waits automatically with only a spinner', async ({
  expect
}) => {
  const { popup, open } = browserWindow({ vi });

  pendingSignIn({ vi });
  const view = mount({ vi, rpcTestTransport, render });

  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  expect(open).toHaveBeenCalledWith('about:blank', '_blank');
  await waitFor(() =>
    expect(popup.location.replace).toHaveBeenCalledWith('https://auth.openai.com/test')
  );
  await waitFor(() => expect(operations.finishChatGptSignIn).toHaveBeenCalledWith(signInAttemptId));
  expect(
    screen.getByRole('status', { name: catalogs.english.AiSettingsWaiting }).tagName.toLowerCase()
  ).toBe('svg');
  expect(
    screen.queryByRole('link', { name: catalogs.english.AiSettingsOpenSignIn })
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'I completed sign-in' })).not.toBeInTheDocument();
  expect(screen.queryByText(catalogs.english.AiSettingsWaiting)).not.toBeInTheDocument();
  view.unmount();
  await waitFor(() => expect(operations.cancelChatGptSignIn).toHaveBeenCalledWith(signInAttemptId));
  expect(popup.close).toHaveBeenCalled();
});

test('offers a recovery link when the browser blocks the sign-in tab', async ({ expect }) => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  pendingSignIn({ vi });
  mount({ vi, rpcTestTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  expect(
    await screen.findByRole('link', { name: catalogs.english.AiSettingsOpenSignIn })
  ).toHaveAttribute('href', 'https://auth.openai.com/test');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel sign-in' }));
  await waitFor(() => expect(operations.cancelChatGptSignIn).toHaveBeenCalledWith(signInAttemptId));
  expect(await screen.findByRole('button', { name: 'Sign in to ChatGPT' })).toBeEnabled();
});

test('closes the sign-in tab when starting authorization fails', async ({ expect }) => {
  const { popup } = browserWindow({ vi });

  vi.mocked(operations.startChatGptSignIn).mockRejectedValue(new Error('Unavailable'));
  mount({ vi, rpcTestTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  await waitFor(() => expect(popup.close).toHaveBeenCalled());
  expect(await screen.findByRole('button', { name: 'Sign in to ChatGPT' })).toBeEnabled();
});

test('finishes automatically, refreshes the account, and closes the browser tab', async ({
  expect
}) => {
  const { popup } = browserWindow({ vi });

  pendingSignIn({ vi });
  vi.mocked(operations.finishChatGptSignIn).mockImplementation(async () => {
    vi.mocked(operations.loadAiSettings).mockResolvedValue({
      settings,
      providers: [],
      status: { signedIn: true, email: 'learner@example.com', sharing: true }
    });

    return { signedIn: true, email: 'learner@example.com', sharing: true };
  });
  mount({ vi, rpcTestTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  expect(await screen.findByRole('button', { name: 'Sign out' })).toBeEnabled();
  expect(screen.getByText('learner@example.com')).toBeInTheDocument();
  expect(popup.close).toHaveBeenCalled();
});

test('a failed sign-in clears the spinner and allows another attempt', async ({ expect }) => {
  const { popup } = browserWindow({ vi });

  pendingSignIn({ vi });
  vi.mocked(operations.finishChatGptSignIn).mockRejectedValue(new Error('Declined'));
  mount({ vi, rpcTestTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  await waitFor(() => expect(popup.close).toHaveBeenCalled());
  expect(await screen.findByRole('button', { name: 'Sign in to ChatGPT' })).toBeEnabled();
  expect(
    screen.queryByRole('status', { name: catalogs.english.AiSettingsWaiting })
  ).not.toBeInTheDocument();
});

test('a cancelled completion cannot clear or close its replacement sign-in', async ({ expect }) => {
  const { popup, open } = browserWindow({ vi });

  open.mockReturnValueOnce(null);
  pendingSignIn({ vi });
  vi.mocked(operations.startChatGptSignIn).mockResolvedValueOnce({
    url: 'https://auth.openai.com/test',
    attemptId: 'b6f2eeb8-26f3-475b-87fb-576c2ff4ea46'
  });
  let rejectOld!: (error: Error) => void;

  vi.mocked(operations.finishChatGptSignIn).mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectOld = reject;
      })
  );
  mount({ vi, rpcTestTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel sign-in' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  await waitFor(() =>
    expect(operations.finishChatGptSignIn).toHaveBeenLastCalledWith(signInAttemptId)
  );
  await act(async () => {
    rejectOld(new Error('Cancelled'));
  });
  expect(
    screen.getByRole('status', { name: catalogs.english.AiSettingsWaiting })
  ).toBeInTheDocument();
  expect(popup.close).not.toHaveBeenCalled();
});

test('allowing plan use asks ChatGPT for consent again', async ({ expect }) => {
  browserWindow({ vi });
  pendingSignIn({ vi });
  mount({ vi, rpcTestTransport, render });
  vi.mocked(operations.loadAiSettings).mockResolvedValue({
    settings,
    providers: [],
    status: { signedIn: true, email: 'learner@example.com', sharing: false }
  });

  fireEvent.click(
    await screen.findByRole('button', { name: catalogs.english.AiSettingsAllowPlan })
  );
  await waitFor(() =>
    expect(operations.startChatGptSignIn).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'chatgpt', reconsent: true })
    )
  );
});

test('unsupported browser origins show localized sign-in guidance and close the blank tab', async ({
  expect
}) => {
  const { popup } = browserWindow({ vi });

  vi.mocked(operations.startChatGptSignIn).mockRejectedValue(
    new StudyError('unsupported', 'Loopback required')
  );
  mount({ vi, rpcTestTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  expect(await screen.findByText(catalogs.english.AiSettingsSignInLocalOnly)).toBeInTheDocument();
  expect(popup.close).toHaveBeenCalled();
});

test('native sign-in opens the system browser without a webview popup', async ({ expect }) => {
  runtime.native = true;
  const { open } = browserWindow({ vi });

  pendingSignIn({ vi });
  const view = mount({ vi, rpcTestTransport, render });

  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  await waitFor(() => expect(runtime.openUrl).toHaveBeenCalledWith('https://auth.openai.com/test'));
  expect(open).not.toHaveBeenCalled();
  expect(
    screen.getByRole('status', { name: catalogs.english.AiSettingsWaiting })
  ).toBeInTheDocument();
  view.unmount();
  await waitFor(() => expect(operations.cancelChatGptSignIn).toHaveBeenCalledWith(signInAttemptId));
});

test('a native browser launch failure cancels its attempt instead of waiting forever', async ({
  expect
}) => {
  runtime.native = true;
  runtime.openUrl.mockRejectedValue(new Error('No browser'));
  pendingSignIn({ vi });
  mount({ vi, rpcTestTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }));
  await waitFor(() => expect(operations.cancelChatGptSignIn).toHaveBeenCalledWith(signInAttemptId));
  expect(await screen.findByRole('button', { name: 'Sign in to ChatGPT' })).toBeEnabled();
});

async function chooseAccount(provider: string, label: string) {
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole('combobox', { name: catalogs.english.AiSettingsProvider })
  );
  await user.click(await screen.findByRole('option', { name: provider }));
  fireEvent.click(await screen.findByRole('button', { name: label }));
}

test('a hosted page offers the desktop app for ChatGPT and leaves other accounts to sign in', async ({
  expect
}) => {
  runtime.origin = 'https://study.example';
  const { open } = browserWindow({ vi });

  mount({ vi, rpcTestTransport, render }, aiSettings.AiAccountSettings, 'page');
  expect(
    await screen.findByRole('link', { name: catalogs.english.AiSettingsGetDesktopApp })
  ).toHaveAttribute('href', 'https://www.usestudy.app/#download');
  expect(screen.getByText(catalogs.english.AiSettingsDesktopOnly)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign in to ChatGPT' })).toBeNull();
  expect(open).not.toHaveBeenCalled();
  expect(operations.startChatGptSignIn).not.toHaveBeenCalled();
});

test.for([
  ['Hugging Face', 'Sign in to Hugging Face', 'huggingface'],
  ['OpenRouter account', 'Sign in to OpenRouter', 'openrouter-signin']
] as const)(
  'on a hosted page %s returns through the callback page until the sign-in ends',
  async ([name, label, provider], { expect }) => {
    runtime.origin = 'https://study.example';
    const { open } = browserWindow({ vi });

    pendingSignIn({ vi });
    operations.receiveSignInCallback.mockImplementation(({ query }) => query === '?state=ours');
    const page = new BroadcastChannel(signInCallbackChannel);

    onTestFinished(() => page.close());
    const answer = new Promise((resolve) =>
      page.addEventListener('message', ({ data }) => resolve(data), { once: true })
    );
    const view = mount({ vi, rpcTestTransport, render }, aiSettings.AiAccountSettings, 'page');

    await chooseAccount(name, label);
    expect(open).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(operations.startChatGptSignIn).toHaveBeenCalledWith({
        provider,
        callbackUrl: 'https://study.example/auth/callback.html'
      })
    );
    page.postMessage({ query: '?state=another' });
    page.postMessage({ query: '?state=ours' });
    expect(await answer).toEqual({ accepted: '?state=ours' });
    expect(operations.receiveSignInCallback).toHaveBeenCalledTimes(2);
    view.unmount();
    await waitFor(() => expect(operations.cancelChatGptSignIn).toHaveBeenCalled());
    page.postMessage({ query: '?state=late' });
    // A second listener on the channel sees the late message once every earlier one had its turn.
    await new Promise<void>((resolve) => {
      const other = new BroadcastChannel(signInCallbackChannel);

      other.addEventListener('message', () => {
        other.close();
        resolve();
      });
      page.postMessage({ query: '?state=last' });
    });
    expect(operations.receiveSignInCallback).toHaveBeenCalledTimes(2);
  }
);
