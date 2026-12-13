import { automaticProjectIcon, StudyError } from '@study/server/api';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import type * as OnboardingModule from '#client/app/onboarding.tsx';
import type * as ReplayModule from '#client/features/onboarding/index.tsx';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type * as HostModule from '#client/lib/host.ts';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

function createApi() {
  return {
    read: vi.fn(),
    save: vi.fn(),
    create: vi.fn(),
    signIn: vi.fn(),
    storage: vi.fn(),
    saveStorage: vi.fn(),
    connect: vi.fn(),
    download: vi.fn(),
    reload: vi.fn(),
    persist: vi.fn()
  };
}

let api: ReturnType<typeof createApi>;

let ReplayOnboarding: typeof ReplayModule.ReplayOnboarding;

let OnboardingProvider: typeof OnboardingModule.OnboardingProvider;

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
  moduleMocks.use(
    vi.doMock('#client/lib/host.ts', async (load) => ({
      ...(await load<typeof HostModule>()),
      requestPersistentStorage: api.persist
    }))
  );
  ({ ReplayOnboarding } = await import('#client/features/onboarding/index.tsx'));
  ({ OnboardingProvider } = await import('./onboarding'));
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
  const routes: Record<string, (input: unknown) => unknown> = {
    'settings.appSettings': api.read,
    'settings.storageSettings': api.storage,
    'settings.saveStorageSettings': api.saveStorage,
    'settings.connectTurso': api.connect,
    'settings.downloadFromTurso': api.download,
    'projects.create': api.create
  };
  const cache = rpcTestTransport(async (tag, input) => (routes[tag] ?? api.save)(input));

  render(
    <cache.wrapper>
      <OnboardingProvider reload={api.reload}>
        <ReplayOnboarding />
      </OnboardingProvider>
    </cache.wrapper>
  );
}

test('shows first run, supports back, and saves completion before closing', async ({ expect }) => {
  mount({ rpcTestTransport, render });
  await screen.findByRole('dialog');
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  fireEvent.click(screen.getByRole('button', { name: /OnboardingNext/ }));
  await screen.findByRole('heading', { name: 'GeneralSettingsLanguage' });
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  await screen.findByRole('dialog');
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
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
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ onboarded: true }))
  );
  expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: 'Biology' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.storage).not.toHaveBeenCalled();
});
test('the browser build asks where the library lives before the welcome and stores the choice', async ({
  expect
}) => {
  vi.stubEnv('MODE', 'worker');
  api.storage.mockResolvedValue({ mode: null });
  api.saveStorage.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
  mount({ rpcTestTransport, render });
  const choice = await screen.findByRole('dialog', { name: 'StorageChoiceTitle' });

  expect(within(choice).getByRole('radio', { name: 'StorageLocal' })).toBeChecked();
  expect(within(choice).queryByRole('textbox', { name: 'StorageTursoUrl' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'OnboardingWelcomeTitle' })).toBeNull();
  fireEvent.click(within(choice).getByRole('button', { name: /OnboardingNext/ }));
  expect(await within(choice).findByRole('alert')).toHaveTextContent('StorageChoiceFailed');
  fireEvent.click(within(choice).getByRole('button', { name: /OnboardingNext/ }));
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  expect(screen.queryByRole('dialog', { name: 'StorageChoiceTitle' })).toBeNull();
  expect(api.saveStorage).toHaveBeenLastCalledWith({ mode: 'local' });
  expect(api.persist).toHaveBeenCalled();
});
test('the browser build connects a Turso database and explains each failure', async ({
  expect
}) => {
  vi.stubEnv('MODE', 'worker');
  api.storage.mockResolvedValue({ mode: null });
  api.connect
    .mockRejectedValueOnce(new StudyError('invalid_input', 'Invalid Turso database URL'))
    .mockRejectedValueOnce(new StudyError('auth', 'Rejected'))
    .mockRejectedValueOnce(new StudyError('transient', 'Unreachable'))
    .mockResolvedValue({ hasLibrary: false });
  mount({ rpcTestTransport, render });
  const choice = await screen.findByRole('dialog', { name: 'StorageChoiceTitle' });

  fireEvent.click(within(choice).getByRole('radio', { name: 'StorageTurso' }));
  expect(within(choice).getByRole('radio', { name: 'StorageTurso' })).toBeChecked();
  fireEvent.change(within(choice).getByRole('textbox', { name: 'StorageTursoUrl' }), {
    target: { value: 'libsql://study-org.turso.io' }
  });
  const token = within(choice).getByLabelText('StorageTursoToken');

  expect(token).toHaveAttribute('type', 'password');
  fireEvent.change(token, { target: { value: 'secret' } });

  for (const message of [
    'StorageTursoInvalid',
    'StorageTursoRejected',
    'StorageTursoUnreachable'
  ]) {
    fireEvent.keyDown(token, { key: 'Enter' });
    await waitFor(() => expect(within(choice).getByRole('alert')).toHaveTextContent(message));
  }

  fireEvent.click(within(choice).getByRole('button', { name: /OnboardingNext/ }));
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  expect(api.connect).toHaveBeenLastCalledWith({
    url: 'libsql://study-org.turso.io',
    token: 'secret'
  });
  expect(api.saveStorage).not.toHaveBeenCalled();
});

/** Connects a Turso database at the first-run step and returns the offer of its library. */
async function connectToLibrary() {
  const choice = await screen.findByRole('dialog', { name: 'StorageChoiceTitle' });

  fireEvent.click(within(choice).getByRole('radio', { name: 'StorageTurso' }));
  fireEvent.change(within(choice).getByRole('textbox', { name: 'StorageTursoUrl' }), {
    target: { value: 'libsql://study-org.turso.io' }
  });
  fireEvent.change(within(choice).getByLabelText('StorageTursoToken'), {
    target: { value: 'secret' }
  });
  fireEvent.click(within(choice).getByRole('button', { name: /OnboardingNext/ }));

  return screen.findByRole('dialog', { name: 'StorageTursoLibraryFoundTitle' });
}

test('a database that already holds a library offers it, and a failed download can be retried', async ({
  expect
}) => {
  vi.stubEnv('MODE', 'worker');
  api.storage.mockResolvedValue({ mode: null });
  api.connect.mockResolvedValue({ hasLibrary: true });
  api.download
    .mockRejectedValueOnce(new StudyError('transient', 'Unreachable'))
    .mockResolvedValue(undefined);
  mount({ rpcTestTransport, render });
  const offer = await connectToLibrary();

  expect(screen.queryByRole('heading', { name: 'OnboardingWelcomeTitle' })).toBeNull();
  fireEvent.click(within(offer).getByRole('button', { name: /StorageTursoLibraryUse/ }));
  expect(await within(offer).findByRole('alert')).toHaveTextContent('StorageTursoDownloadFailed');
  fireEvent.click(within(offer).getByRole('button', { name: /StorageTursoLibraryUse/ }));
  await waitFor(() => expect(api.reload).toHaveBeenCalledOnce());
  expect(api.download).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('heading', { name: 'OnboardingWelcomeTitle' })).toBeNull();
});
test('declining the database library continues with an empty one', async ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  api.storage.mockResolvedValue({ mode: null });
  api.connect.mockResolvedValue({ hasLibrary: true });
  mount({ rpcTestTransport, render });
  const offer = await connectToLibrary();

  fireEvent.click(within(offer).getByRole('button', { name: 'StorageTursoLibraryStartEmpty' }));
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  expect(screen.queryByRole('dialog', { name: 'StorageTursoLibraryFoundTitle' })).toBeNull();
  expect(api.download).not.toHaveBeenCalled();
});
test('a chosen library location goes straight to the welcome', async ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  api.storage.mockResolvedValue({ mode: 'local' });
  mount({ rpcTestTransport, render });
  await screen.findByRole('heading', { name: 'OnboardingWelcomeTitle' });
  expect(screen.queryByRole('dialog', { name: 'StorageChoiceTitle' })).toBeNull();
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
  expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ onboarded: true }));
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
