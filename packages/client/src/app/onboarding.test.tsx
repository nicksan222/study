import { automaticProjectIcon } from '@study/server/api';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { onTestFinished, vi } from 'vite-plus/test';

import type * as OnboardingModule from '#client/app/onboarding.tsx';
import type * as ReplayModule from '#client/features/onboarding/index.tsx';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type * as WebInstallModule from '#client/lib/web-install.ts';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

function createApi() {
  return { read: vi.fn(), save: vi.fn(), create: vi.fn(), signIn: vi.fn() };
}

let api: ReturnType<typeof createApi>;

let ReplayOnboarding: typeof ReplayModule.ReplayOnboarding;

let OnboardingProvider: typeof OnboardingModule.OnboardingProvider;

let webInstall: typeof WebInstallModule;

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  moduleMocks.use(
    vi.doMock('#client/pages/settings/general/index.tsx', () => ({
      GeneralSettings: () => <div>Language control</div>
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/pages/settings/general/use-general.ts', () => ({
      useGeneralSettings: () => ({
        data: { language: 1, appearance: 3 },
        pending: false,
        setLanguage: () => {}
      })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/pages/settings/theme-library.tsx', () => ({
      ColorScheme: () => <div>Appearance control</div>
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/pages/settings/use-page.ts', () => ({
      useAppearance: () => ({ data: {}, error: false, pending: false, setAppearance: () => {} })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/pages/settings/ai/index.tsx', () => ({
      AiAccountSettings: () => <button onClick={api.signIn}>ChatGPT sign in</button>
    }))
  );
  ({ ReplayOnboarding } = await import('#client/features/onboarding/index.tsx'));
  ({ OnboardingProvider } = await import('./onboarding'));
  webInstall = await import('#client/lib/web-install.ts');
});

test.afterEach(() => {
  vi.resetAllMocks();
});

function mount(
  { rpcTestTransport, render }: Pick<ClientTestContext, 'rpcTestTransport' | 'render'>,
  onboarded = false,
  loadError = false
) {
  if (loadError) api.read.mockRejectedValue(new Error('offline'));
  else api.read.mockResolvedValue({ onboarded, language: 1, appearance: 3, zoomPercent: 100 });

  api.save.mockResolvedValue({});
  api.create.mockResolvedValue({
    id: 1n,
    name: 'Biology',
    icon: automaticProjectIcon,
    examOn: null,
    createdAt: 1n,
    updatedAt: 1n
  });
  const cache = rpcTestTransport(async (tag, input) =>
    tag === 'settings.appSettings'
      ? api.read()
      : tag === 'projects.create'
        ? api.create(input)
        : api.save(input)
  );

  render(
    <cache.wrapper>
      <OnboardingProvider>
        <ReplayOnboarding />
      </OnboardingProvider>
    </cache.wrapper>
  );
}

test('shows first run, supports back, and saves completion before closing', async ({ expect }) => {
  mount({ rpcTestTransport, render });
  await screen.findByRole('dialog');
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  const username = screen.getByRole('textbox', { name: 'OnboardingUsername' });

  expect(screen.getByDisplayValue(/^[a-z]+-[a-z]+-[a-z0-9]+$/)).toBe(username);
  fireEvent.change(username, { target: { value: 'bad name' } });
  expect(screen.getByRole('button', { name: /OnboardingNext/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'OnboardingSkip' })).toBeEnabled();
  expect(screen.getByRole('alert')).toHaveTextContent('OnboardingUsernameInvalid');
  fireEvent.change(username, { target: { value: 'sky-watcher' } });
  expect(screen.getByRole('button', { name: /OnboardingNext/ })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: /OnboardingNext/ }));
  await screen.findByRole('heading', { name: 'GeneralSettingsLanguage' });
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  await screen.findByRole('dialog');
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  expect(screen.getByRole('textbox', { name: 'OnboardingUsername' })).toHaveValue('sky-watcher');
  fireEvent.click(screen.getByRole('button', { name: /OnboardingNext/ }));

  for (const title of [
    'ColorScheme',
    'OnboardingSubjectsTitle',
    'OnboardingNotesTitle',
    'OnboardingPagesTitle',
    'OnboardingWorkflowTitle',
    'OnboardingConnectTitle'
  ]) {
    fireEvent.click(screen.getByRole('button', { name: /OnboardingNext/ }));
    await screen.findByRole('heading', { name: title });
    expect(api.save).not.toHaveBeenCalled();

    if (title === 'OnboardingSubjectsTitle') {
      fireEvent.click(screen.getByRole('button', { name: 'OnboardingSuggestionStatistics' }));
      expect(screen.getByRole('textbox', { name: 'OnboardingFirstSubject' })).toHaveValue(
        'OnboardingSuggestionStatistics'
      );
      fireEvent.change(screen.getByRole('textbox', { name: 'OnboardingFirstSubject' }), {
        target: { value: '  Biology ' }
      });
    }

    if (title === 'OnboardingPagesTitle')
      expect(
        screen.getByRole('heading', { name: 'OnboardingSamplePageTitle' })
      ).toBeInTheDocument();

    if (title === 'OnboardingWorkflowTitle') {
      fireEvent.click(screen.getByRole('button', { name: 'OnboardingPreviewTransform' }));
      expect(
        screen.getByRole('heading', { name: 'OnboardingSamplePageTitle' })
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'OnboardingPreviewNotes' }));
      expect(screen.getByText('OnboardingSampleEntry')).toBeInTheDocument();
    }
  }

  expect(screen.getByRole('button', { name: /OnboardingFinish/ })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'ChatGPT sign in' }));
  expect(api.signIn).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: /OnboardingFinish/ }));
  await waitFor(() =>
    expect(api.save).toHaveBeenCalledWith(
      expect.objectContaining({ onboarded: true, username: 'sky-watcher' })
    )
  );
  expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: 'Biology' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
test('creates the first subject once when finishing is retried', async ({ expect }) => {
  mount({ rpcTestTransport, render });
  api.save.mockRejectedValueOnce(new Error('offline'));
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });

  for (let step = 0; step < 7; step++) {
    if (step === 3)
      fireEvent.change(await screen.findByRole('textbox', { name: 'OnboardingFirstSubject' }), {
        target: { value: 'Biology' }
      });

    fireEvent.click(screen.getByRole('button', { name: /OnboardingNext/ }));
  }

  await screen.findByRole('heading', { name: 'OnboardingConnectTitle' });
  fireEvent.click(screen.getByRole('button', { name: /OnboardingFinish/ }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: /OnboardingFinish/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: 'Biology' });
  expect(api.save).toHaveBeenCalledTimes(2);
});
test('skipping does not create a subject', async ({ expect }) => {
  mount({ rpcTestTransport, render });
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });

  for (let step = 0; step < 3; step++)
    fireEvent.click(screen.getByRole('button', { name: /OnboardingNext/ }));

  fireEvent.change(await screen.findByRole('textbox', { name: 'OnboardingFirstSubject' }), {
    target: { value: 'Biology' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'OnboardingSkip' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.save).toHaveBeenCalledWith(
    expect.objectContaining({ onboarded: true, username: expect.any(String) })
  );
  expect(api.create).not.toHaveBeenCalled();
});
test('does not reopen completed onboarding until replay, which starts at welcome', async ({
  expect
}) => {
  mount({ rpcTestTransport, render }, true);
  await screen.findByRole('button', { name: 'ReplayOnboarding' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'ReplayOnboarding' }));
  await screen.findByRole('dialog');
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  fireEvent.click(screen.getByRole('button', { name: 'OnboardingSkip' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'ReplayOnboarding' }));
  await screen.findByRole('dialog');
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
});
test('retains the flow on save failure and allows retry', async ({ expect }) => {
  mount({ rpcTestTransport, render });
  api.save.mockRejectedValueOnce(new Error('offline'));
  await screen.findByRole('dialog');
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  fireEvent.click(screen.getByRole('button', { name: 'OnboardingSkip' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'OnboardingSkip' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('keeps first run closed when settings cannot be loaded', async ({ expect }) => {
  mount({ rpcTestTransport, render }, false, true);
  await waitFor(() => expect(api.read).toHaveBeenCalled());
  expect(screen.queryByRole('dialog')).toBeNull();
});

function browserOffersInstall(prompt = async () => ({ outcome: 'dismissed' })) {
  act(() => void window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt })));
}

function watchInstall() {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  onTestFinished(webInstall.watchWebInstall());
}

function next() {
  fireEvent.click(screen.getByRole('button', { name: /OnboardingNext/ }));
}

test('offers to install the web app once the language is chosen and confirms it', async ({
  expect
}) => {
  watchInstall();
  mount({ rpcTestTransport, render });
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  browserOffersInstall(async () => {
    window.dispatchEvent(new Event('appinstalled'));

    return { outcome: 'accepted' };
  });
  next();
  await screen.findByRole('heading', { name: 'GeneralSettingsLanguage' });
  next();
  await screen.findByRole('heading', { name: 'OnboardingInstallTitle' });
  fireEvent.click(screen.getByRole('button', { name: 'InstallAction' }));
  expect(await screen.findByText('InstallDoneTitle')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'InstallAction' })).toBeNull();
  next();
  await screen.findByRole('heading', { name: 'ColorScheme' });
});

test('a dismissed install offer leaves setup where it was', async ({ expect }) => {
  watchInstall();
  mount({ rpcTestTransport, render });
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  browserOffersInstall();
  next();
  await screen.findByRole('heading', { name: 'GeneralSettingsLanguage' });
  next();
  fireEvent.click(await screen.findByRole('button', { name: 'InstallAction' }));
  expect(await screen.findByText('InstallLaterTitle')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'OnboardingInstallTitle' })).toBeInTheDocument();
});

test('an install offer made after the welcome does not move the current step', async ({
  expect
}) => {
  watchInstall();
  mount({ rpcTestTransport, render });
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  next();
  await screen.findByRole('heading', { name: 'GeneralSettingsLanguage' });
  browserOffersInstall();
  expect(screen.getByRole('heading', { name: 'GeneralSettingsLanguage' })).toBeInTheDocument();
  next();
  await screen.findByRole('heading', { name: 'ColorScheme' });
});
