import {
  backupIdSchema,
  MAX_BACKUP_BYTES,
  restoreTokenSchema,
  StudyError
} from '@study/server/api';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type * as StorageModeModule from '#client/lib/storage-mode.queries.ts';
import type * as BackupQueriesModule from '#client/pages/settings/data/data-owner.queries.ts';
import type * as DataModule from '#client/pages/settings/data/index.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

let DataSettings: typeof DataModule.DataSettings;

let backupQueries: typeof BackupQueriesModule;

const navigate = vi.fn((_options: object) => Promise.resolve());

let storageMode: object = { mode: 'local' };

test.beforeEach(async ({ moduleMocks }) => {
  navigate.mockClear();
  moduleMocks.use(
    vi.doMock('@tanstack/react-router', () => ({
      useRouter: () => ({ navigate, history: { location: { href: '/settings?page=data' } } })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/pages/settings/data/data-owner.queries.ts', async (load) => ({
      ...(await load<typeof BackupQueriesModule>()),
      useDataSettings: vi.fn()
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => ({
        t: (key: string, params?: { time?: string }) =>
          params?.time ? `${key} ${params.time}` : key,
        locale: 'english',
        number: String,
        date: (seconds: number | bigint) => `date:${seconds}`
      })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/storage-mode.queries.ts', async (load) => ({
      ...(await load<typeof StorageModeModule>()),
      useStorageMode: () => ({ data: storageMode })
    }))
  );
  ({ DataSettings } = await import('./index'));
  backupQueries = await import('./data-owner.queries');
});

const id = backupIdSchema.parse('11111111-1111-4111-8111-111111111111');

const scope = {
  materials: 1,
  versions: 2,
  pages: 3,
  pageVersions: 4,
  extractions: 2,
  pageRetirements: 0,
  sources: 4,
  collections: 5,
  notes: 6,
  annotations: 7,
  quizAttempts: 8,
  cardReviews: 9,
  practiceSlots: 10,
  tombstones: 0,
  historyPrunes: 0,
  prunedVersions: 0
};

const backup = {
  id,
  format: 'study-managed-backup' as const,
  version: 2 as const,
  createdAtMs: 1,
  schema: 'a'.repeat(64),
  sha256: 'b'.repeat(64),
  bytes: 100,
  scope,
  credentials: 'excluded' as const,
  nativeWork: 'preserved' as const
};

function model({ vi }: Pick<ClientTestContext, 'vi'>) {
  const owner = backupQueries.dataOwner(rpcTestTransport(async () => undefined).transport);

  vi.spyOn(owner, 'refresh').mockResolvedValue(undefined);
  vi.spyOn(owner, 'create').mockResolvedValue(undefined);
  vi.spyOn(owner, 'importFile').mockResolvedValue(undefined);
  vi.spyOn(owner, 'download').mockResolvedValue(undefined);
  vi.spyOn(owner, 'preview').mockResolvedValue(undefined);
  vi.spyOn(owner, 'delete').mockResolvedValue(undefined);
  vi.spyOn(owner, 'discard').mockResolvedValue(undefined);
  vi.spyOn(owner, 'accept').mockResolvedValue(undefined);
  vi.spyOn(owner, 'clearPreview').mockImplementation(() => {});
  vi.spyOn(owner, 'acknowledgeUncertain').mockImplementation(() => {});
  const state: ReturnType<typeof backupQueries.useDataSettings>['state'] = {
    busy: false,
    loaded: true,
    statusReady: true,
    listReady: true,
    backups: [{ ...backup, schemaCompatible: true }],
    reconciled: true,
    status: { state: 'idle' as const, backupId: null, recoveryCopy: false },
    preview: {
      token: restoreTokenSchema.parse(id),
      backup,
      current: scope,
      target: 'c'.repeat(64),
      requiresRestart: true as const,
      requiresSignIn: true as const,
      replacesAllContent: true as const,
      backupRetainsDeletedContent: true as const,
      blockedByCurrentBarriers: false
    }
  };

  return { state, owner };
}

function supply({ vi }: Pick<ClientTestContext, 'vi'>, value: ReturnType<typeof model>) {
  vi.mocked(backupQueries.useDataSettings).mockReturnValue(value);
}

test.beforeEach(() => vi.clearAllMocks());

test('explains unavailable backups without reading backup state', ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  render(<DataSettings />, { wrapper: rpcTestTransport(() => Promise.resolve()).wrapper });
  expect(screen.getByRole('heading', { name: 'DataSettingsTitle' })).toBeVisible();
  expect(screen.getByText('DataBackupsUnavailable')).toBeVisible();
  expect(screen.getByRole('group', { name: 'StorageModeTitle' })).toHaveTextContent('StorageLocal');
  expect(backupQueries.useDataSettings).not.toHaveBeenCalled();
});

test('uploads the library to the connected Turso database and reports each outcome', async ({
  expect
}) => {
  vi.stubEnv('MODE', 'worker');
  storageMode = {
    mode: 'turso',
    url: 'https://study-org.turso.io',
    lastUpload: { revision: '22222222-2222-4222-8222-222222222222', uploadedAtMs: 1_000_000 }
  };
  const upload = vi
    .fn()
    .mockRejectedValueOnce(new StudyError('auth', 'Rejected'))
    .mockRejectedValueOnce(new StudyError('transient', 'Unreachable'))
    .mockResolvedValue({
      revision: '33333333-3333-4333-8333-333333333333',
      uploadedAtMs: 2_000_000
    });
  const rpc = rpcTestTransport((tag) =>
    tag === 'settings.uploadToTurso' ? upload() : Promise.reject(new Error(tag))
  );

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    const location = screen.getByRole('group', { name: 'StorageModeTitle' });
    const button = within(screen.getByRole('group', { name: 'StorageTursoUploadTitle' })).getByRole(
      'button',
      { name: 'StorageTursoUploadNow' }
    );

    expect(location).toHaveTextContent('StorageTurso · study-org.turso.io');
    expect(location).toHaveTextContent('StorageTursoSyncHelp');
    expect(screen.getByRole('status')).toHaveTextContent('StorageTursoUploaded date:1000');

    for (const message of ['StorageTursoUploadRejected', 'StorageTursoUploadFailed']) {
      fireEvent.click(button);
      expect(await screen.findByText(message)).toBeVisible();
    }

    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('StorageTursoUploaded date:2000')
    );
    expect(screen.queryByText('StorageTursoUploadFailed')).toBeNull();
    expect(upload).toHaveBeenCalledTimes(3);
  } finally {
    storageMode = { mode: 'local' };
  }
});

test('asks before replacing an upload this browser has not downloaded', async ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  storageMode = { mode: 'turso', url: 'https://study-org.turso.io' };
  const conflict = new StudyError('invalid_input', 'Unseen upload', {
    reason: 'turso.upload_conflict'
  });
  const upload = vi
    .fn()
    .mockRejectedValueOnce(conflict)
    .mockRejectedValueOnce(conflict)
    .mockResolvedValue({
      revision: '33333333-3333-4333-8333-333333333333',
      uploadedAtMs: 2_000_000
    });
  const rpc = rpcTestTransport((tag, input) =>
    tag === 'settings.uploadToTurso' ? upload(input) : Promise.reject(new Error(tag))
  );
  const press = async () => {
    fireEvent.click(
      within(screen.getByRole('group', { name: 'StorageTursoUploadTitle' })).getByRole('button', {
        name: 'StorageTursoUploadNow'
      })
    );

    return screen.findByRole('dialog', { name: 'StorageTursoConflictTitle' });
  };

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    const dialog = await press();

    expect(dialog).toHaveTextContent('StorageTursoConflictWarning');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('ErrorStateTitle')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();

    fireEvent.click(
      within(await press()).getByRole('button', { name: 'StorageTursoConflictReplace' })
    );
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('StorageTursoUploaded date:2000')
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(upload.mock.calls).toEqual([[{}], [{}], [{ overwrite: true }]]);
  } finally {
    storageMode = { mode: 'local' };
  }
});

test('reports automatic uploads, and pauses them on an upload this browser has not downloaded', async ({
  expect
}) => {
  vi.stubEnv('MODE', 'worker');
  storageMode = {
    mode: 'turso',
    url: 'https://study-org.turso.io',
    lastUpload: { revision: '22222222-2222-4222-8222-222222222222', uploadedAtMs: 1_000_000 }
  };
  let status = 'pending';
  const rpc = rpcTestTransport((tag) =>
    tag === 'settings.tursoSync' ? Promise.resolve({ status }) : Promise.reject(new Error(tag))
  );
  const shows = async (next: string) => {
    status = next;
    await act(() => rpc.notify());
  };

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    expect(screen.getByRole('group', { name: 'StorageModeTitle' })).toHaveTextContent(
      'StorageTursoSyncHelp'
    );
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('StorageTursoSyncPending')
    );

    await shows('uploading');
    expect(screen.getByRole('status')).toHaveTextContent('StorageTursoSyncUploading');

    await shows('idle');
    expect(screen.getByRole('status')).toHaveTextContent('StorageTursoUploaded date:1000');
    expect(screen.queryByRole('alert')).toBeNull();

    await shows('conflict');
    expect(screen.getByRole('alert', { name: 'StorageTursoSyncPausedTitle' })).toHaveTextContent(
      'StorageTursoSyncPausedDescription'
    );

    await shows('failed');
    expect(screen.queryByText('StorageTursoSyncPausedTitle')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('StorageTursoUploadFailed');
  } finally {
    storageMode = { mode: 'local' };
  }
});

test('replaces the library with the Turso snapshot once confirmed, then reloads on it', async ({
  expect
}) => {
  vi.stubEnv('MODE', 'worker');
  storageMode = { mode: 'turso', url: 'https://study-org.turso.io' };
  const download = vi
    .fn()
    .mockRejectedValueOnce(new StudyError('not_found', 'No snapshot'))
    .mockRejectedValueOnce(new StudyError('auth', 'Rejected'))
    .mockRejectedValueOnce(new StudyError('transient', 'Unreachable'))
    .mockResolvedValue(undefined);
  const rpc = rpcTestTransport((tag) =>
    tag === 'settings.downloadFromTurso' ? download() : Promise.reject(new Error(tag))
  );
  const confirm = () => {
    fireEvent.click(
      within(screen.getByRole('group', { name: 'StorageTursoDownloadTitle' })).getByRole('button', {
        name: 'StorageTursoDownloadNow'
      })
    );
    const dialog = screen.getByRole('alertdialog', { name: 'DataImportLibraryTitle' });

    expect(dialog).toHaveTextContent('StorageTursoDownloadWarning');
    fireEvent.change(within(dialog).getByLabelText('DataImportLibraryConfirmationInstruction'), {
      target: { value: 'DataImportLibraryConfirmationWord' }
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'StorageTursoDownloadNow' }));
  };

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    expect(screen.getByRole('group', { name: 'StorageModeTitle' })).toHaveTextContent(
      'StorageTursoSyncHelp'
    );

    for (const message of [
      'StorageTursoDownloadEmpty',
      'StorageTursoDownloadRejected',
      'StorageTursoDownloadFailed'
    ]) {
      confirm();
      expect(await screen.findByText(message)).toBeVisible();
      expect(screen.queryByRole('alertdialog')).toBeNull();
    }

    expect(navigate).not.toHaveBeenCalled();
    confirm();
    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        [{ href: '/settings?page=data', reloadDocument: true, replace: true }]
      ])
    );
    expect(download).toHaveBeenCalledTimes(4);
  } finally {
    storageMode = { mode: 'local' };
  }
});

test('warns before a download replaces changes this device has not uploaded', async ({
  expect
}) => {
  vi.stubEnv('MODE', 'worker');
  storageMode = { mode: 'turso', url: 'https://study-org.turso.io' };
  let status = 'idle';
  const download = vi.fn(() => Promise.resolve());
  const rpc = rpcTestTransport((tag) => {
    if (tag === 'settings.tursoSync') return Promise.resolve({ status });

    return tag === 'settings.downloadFromTurso' ? download() : Promise.reject(new Error(tag));
  });
  const open = async (next: string) => {
    status = next;
    await act(() => rpc.notify());
    fireEvent.click(
      within(screen.getByRole('group', { name: 'StorageTursoDownloadTitle' })).getByRole('button', {
        name: 'StorageTursoDownloadNow'
      })
    );

    return screen.getByRole('alertdialog', { name: 'DataImportLibraryTitle' });
  };

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });

    for (const [next, warning] of [
      ['idle', 'StorageTursoDownloadWarning'],
      ['uploading', 'StorageTursoDownloadUnsentWarning'],
      ['pending', 'StorageTursoDownloadUnsentWarning'],
      ['conflict', 'StorageTursoDownloadUnsentWarning'],
      ['failed', 'StorageTursoDownloadUnsentWarning']
    ] as const) {
      const dialog = await open(next);

      expect(dialog).toHaveAccessibleDescription(warning);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    }

    expect(download).not.toHaveBeenCalled();
    const dialog = await open('pending');

    fireEvent.change(within(dialog).getByLabelText('DataImportLibraryConfirmationInstruction'), {
      target: { value: 'DataImportLibraryConfirmationWord' }
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'StorageTursoDownloadNow' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledTimes(1);
  } finally {
    storageMode = { mode: 'local' };
  }
});

/** Open a Turso connection form from its settings row, enter a token and save it. */
async function saveConnection(row: string, button: string, token: string) {
  fireEvent.click(
    within(screen.getByRole('group', { name: row })).getByRole('button', { name: button })
  );
  const dialog = await screen.findByRole('dialog', { name: row });

  fireEvent.change(within(dialog).getByLabelText('StorageTursoToken'), {
    target: { value: token }
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

  return dialog;
}

test('connects a library kept on this device to Turso from Data settings', async ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  const connect = vi
    .fn()
    .mockRejectedValueOnce(new StudyError('auth', 'Rejected'))
    .mockResolvedValue({ hasLibrary: false });
  const rpc = rpcTestTransport((tag, input) =>
    tag === 'settings.connectTurso' ? connect(input) : Promise.reject(new Error(tag))
  );

  render(<DataSettings />, { wrapper: rpc.wrapper });
  expect(screen.getByRole('group', { name: 'StorageTurso' })).toHaveTextContent('StorageTursoHelp');
  fireEvent.click(screen.getByRole('button', { name: 'StorageTursoConnect' }));
  const dialog = await screen.findByRole('dialog', { name: 'StorageTurso' });

  fireEvent.change(within(dialog).getByLabelText('StorageTursoUrl'), {
    target: { value: 'libsql://study-org.turso.io' }
  });
  fireEvent.change(within(dialog).getByLabelText('StorageTursoToken'), {
    target: { value: 'bad' }
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(await within(dialog).findByText('StorageTursoRejected')).toBeVisible();

  fireEvent.change(within(dialog).getByLabelText('StorageTursoToken'), {
    target: { value: 'good' }
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(connect.mock.calls).toEqual([
    [{ url: 'libsql://study-org.turso.io', token: 'bad' }],
    [{ url: 'libsql://study-org.turso.io', token: 'good' }]
  ]);
});

test('replaces the token of the connected database, keeping its URL', async ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  storageMode = { mode: 'turso', url: 'https://study-org.turso.io' };
  const connect = vi.fn().mockResolvedValue({ hasLibrary: false });
  const rpc = rpcTestTransport((tag, input) => {
    if (tag === 'settings.tursoSync')
      return Promise.resolve({ status: 'failed', tokenMissing: true });

    return tag === 'settings.connectTurso' ? connect(input) : Promise.reject(new Error(tag));
  });

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    expect(await screen.findByText('StorageTursoTokenMissing')).toBeVisible();
    expect(screen.queryByText('StorageTursoUploadFailed')).toBeNull();

    const dialog = await saveConnection(
      'StorageTursoReplaceToken',
      'StorageTursoReplaceToken',
      'new'
    );

    expect(within(dialog).getByLabelText('StorageTursoUrl')).toHaveValue(
      'https://study-org.turso.io'
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(connect.mock.calls).toEqual([[{ url: 'https://study-org.turso.io', token: 'new' }]]);
  } finally {
    storageMode = { mode: 'local' };
  }
});

test('stops syncing with Turso only once confirmed', async ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  storageMode = { mode: 'turso', url: 'https://study-org.turso.io' };
  const save = vi
    .fn()
    .mockRejectedValueOnce(new StudyError('transient', 'Busy'))
    .mockResolvedValue({});
  const rpc = rpcTestTransport((tag, input) =>
    tag === 'settings.saveStorageSettings' ? save(input) : Promise.reject(new Error(tag))
  );
  const open = () => {
    fireEvent.click(
      within(screen.getByRole('group', { name: 'StorageTursoStop' })).getByRole('button', {
        name: 'StorageTursoStop'
      })
    );

    return screen.findByRole('dialog', { name: 'StorageTursoStopConfirmTitle' });
  };

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    let dialog = await open();

    expect(dialog).toHaveTextContent('StorageTursoStopWarning');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(save).not.toHaveBeenCalled();

    dialog = await open();
    fireEvent.click(within(dialog).getByRole('button', { name: 'StorageTursoStop' }));
    expect(await within(dialog).findByText('StorageChoiceFailed')).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: 'StorageTursoStop' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(save.mock.calls).toEqual([[{ mode: 'local' }], [{ mode: 'local' }]]);
  } finally {
    storageMode = { mode: 'local' };
  }
});

test('reports a failed library export where backups are unavailable', async ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  const rpc = rpcTestTransport(() => Promise.reject(new Error('export failed')));
  const release = rpc.configure();

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    fireEvent.click(screen.getByRole('button', { name: 'DataExportLibrary' }));
    expect(await screen.findByText('DataExportFailed')).toBeVisible();
    expect(screen.getByText('DataBackupsUnavailable')).toBeVisible();
  } finally {
    release();
  }
});

/** Choose a library file, then type the confirmation word in the replacement dialog. */
function chooseLibrary(file: File) {
  fireEvent.change(screen.getByLabelText('DataImportLibrary', { selector: 'input' }), {
    target: { files: [file] }
  });
  const dialog = screen.getByRole('alertdialog', { name: 'DataImportLibraryTitle' });

  fireEvent.change(within(dialog).getByLabelText('DataImportLibraryConfirmationInstruction'), {
    target: { value: 'DataImportLibraryConfirmationWord' }
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'DataImportLibrary' }));
}

test('replaces the library with a confirmed file, then reloads on it', async ({ expect }) => {
  vi.stubEnv('MODE', 'worker');
  const calls: unknown[] = [];
  const rpc = rpcTestTransport((tag, input) => {
    calls.push([tag, input]);

    return Promise.resolve();
  });
  const release = rpc.configure();

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    chooseLibrary(new File([new Uint8Array([1, 2, 3])], 'library.sqlite'));
    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        [{ href: '/settings?page=data', reloadDocument: true, replace: true }]
      ])
    );
    expect(calls).toEqual([['system.importLibrary', new Uint8Array([1, 2, 3])]]);
  } finally {
    release();
  }
});

test('reports an oversized or refused library file and stays on the current one', async ({
  expect
}) => {
  vi.stubEnv('MODE', 'worker');
  const read = vi.fn(() => Promise.reject(new Error('import failed')));
  const rpc = rpcTestTransport(read);
  const release = rpc.configure();
  const large = new File([], 'large.sqlite');

  Object.defineProperty(large, 'size', { value: MAX_BACKUP_BYTES + 1 });

  try {
    render(<DataSettings />, { wrapper: rpc.wrapper });
    fireEvent.change(screen.getByLabelText('DataImportLibrary', { selector: 'input' }), {
      target: { files: [large] }
    });
    expect(screen.getByText('DataImportLibraryTooLarge')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).toBeNull();

    chooseLibrary(new File([new Uint8Array([1])], 'library.sqlite'));
    expect(await screen.findByText('DataImportLibraryFailed')).toBeVisible();
    expect(read).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
  } finally {
    release();
  }
});

test('shows complete scopes and requires deliberate acceptance of the exact reviewed backup', ({
  expect
}) => {
  const value = model({ vi });

  supply({ vi }, value);
  render(<DataSettings />);
  expect(screen.getByText('DataRestoreWarning')).toBeInTheDocument();
  Object.keys(scope).forEach((key) =>
    expect(screen.getByText(`DataScope${key}`)).toBeInTheDocument()
  );
  expect(screen.queryByText(backup.schema)).toBeNull();
  const accept = screen.getByRole('button', { name: 'DataAccept' });

  expect(accept).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'DataRestoreConfirmationInstruction' }), {
    target: { value: 'DataRestoreConfirmationWord' }
  });
  fireEvent.click(accept);
  expect(value.owner.accept).toHaveBeenCalledWith(value.state.preview);
});

test('resets deliberate intent when the preview token changes and blocks barriers', ({
  expect
}) => {
  const value = model({ vi });

  supply({ vi }, value);
  const { rerender } = render(<DataSettings />);

  fireEvent.change(screen.getByRole('textbox', { name: 'DataRestoreConfirmationInstruction' }), {
    target: { value: 'DataRestoreConfirmationWord' }
  });
  value.state.preview = {
    ...value.state.preview!,
    token: restoreTokenSchema.parse('22222222-2222-4222-8222-222222222222')
  };
  supply({ vi }, value);
  rerender(<DataSettings />);
  expect(screen.getByRole('button', { name: 'DataAccept' })).toBeDisabled();
  expect(screen.getByRole('textbox', { name: 'DataRestoreConfirmationInstruction' })).toHaveValue(
    ''
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'DataRestoreConfirmationInstruction' }), {
    target: { value: 'DataRestoreConfirmationWord' }
  });
  expect(screen.getByRole('button', { name: 'DataAccept' })).toBeEnabled();
  value.state.preview = { ...value.state.preview!, blockedByCurrentBarriers: true };
  supply({ vi }, value);
  rerender(<DataSettings />);
  expect(screen.getByText('DataBlocked')).toBeInTheDocument();
  expect(
    screen.getByRole('textbox', { name: 'DataRestoreConfirmationInstruction' })
  ).toBeDisabled();
  expect(value.owner.accept).not.toHaveBeenCalled();
  value.state.preview = { ...value.state.preview!, blockedByCurrentBarriers: false };
  supply({ vi }, value);
  rerender(<DataSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'DataAccept' }));
  expect(value.owner.accept).toHaveBeenCalledWith(value.state.preview);
});

test('requires deliberate recovery discard', ({ expect }) => {
  const value = model({ vi });

  value.state.preview = undefined;
  value.state.status = { ...value.state.status!, recoveryCopy: true };
  supply({ vi }, value);
  render(<DataSettings />);
  expect(screen.getByText('DataRecovery')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'DataDiscard' }));
  const buttons = screen.getAllByRole('button', { name: 'DataDiscard' });

  expect(buttons.at(-1)).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'DeleteConfirmationInstruction' }), {
    target: { value: 'DeleteConfirmationWord' }
  });
  fireEvent.click(buttons.at(-1)!);
  expect(value.owner.discard).toHaveBeenCalledOnce();
});

test('keeps implementation identities out while replacement scope and consent stay visible', ({
  expect
}) => {
  supply({ vi }, model({ vi }));
  render(<DataSettings />);
  expect(screen.queryByText(backup.schema)).toBeNull();
  expect(screen.queryByText(backup.sha256)).toBeNull();
  expect(screen.queryByText('workspace.details')).toBeNull();
  expect(screen.getByText('DataRestoreWarning')).toBeVisible();
  expect(screen.getByRole('table')).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'DataRestoreConfirmationInstruction' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'DataAccept' })).toBeDisabled();
});

test('keeps known downloads and deliberate recovery available when only the list is unavailable', ({
  expect
}) => {
  const value = model({ vi });

  value.state.preview = undefined;
  value.state.listReady = false;
  value.state.error = 'read';
  value.state.status = { ...value.state.status!, recoveryCopy: true };
  supply({ vi }, value);
  render(<DataSettings />);
  expect(screen.getByText('DataListError')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'DataDownload' }));
  expect(value.owner.download).toHaveBeenCalledWith(id);
  expect(
    within(screen.getByRole('group', { name: 'DataImport' })).getByLabelText('DataImport')
  ).toBeDisabled();
  expect(screen.getByRole('button', { name: 'DataDelete' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'DataCreate' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'DataPreview' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'DataDiscard' }));
  const confirmation = screen.getAllByRole('button', { name: 'DataDiscard' }).at(-1)!;

  expect(confirmation).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'DeleteConfirmationInstruction' }), {
    target: { value: 'DeleteConfirmationWord' }
  });
  fireEvent.click(confirmation);
  expect(value.owner.discard).toHaveBeenCalledOnce();
});

test('renders distinct current and backup counts for every scope outside diagnostics', ({
  expect
}) => {
  const value = model({ vi });

  value.state.preview = {
    ...value.state.preview!,
    current: { ...scope, tombstones: 11, historyPrunes: 12, prunedVersions: 13 },
    backup: {
      ...backup,
      scope: { ...scope, tombstones: 21, historyPrunes: 22, prunedVersions: 23 }
    },
    blockedByCurrentBarriers: true
  };
  value.state.status = { ...value.state.status!, recoveryCopy: true };
  supply({ vi }, value);
  render(<DataSettings />);
  const table = screen.getByRole('table');

  for (const [key, current, archived] of [
    ['materials', '1', '1'],
    ['versions', '2', '2'],
    ['pages', '3', '3'],
    ['sources', '4', '4'],
    ['collections', '5', '5'],
    ['notes', '6', '6'],
    ['annotations', '7', '7'],
    ['quizAttempts', '8', '8'],
    ['cardReviews', '9', '9'],
    ['practiceSlots', '10', '10'],
    ['tombstones', '11', '21'],
    ['historyPrunes', '12', '22'],
    ['prunedVersions', '13', '23']
  ]) {
    const row = within(table)
      .getByRole('rowheader', { name: `DataScope${key}` })
      .closest('tr')!;

    expect(row).toBeVisible();
    expect(
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent)
    ).toEqual([current, archived]);
  }

  for (const warning of ['DataRestoreWarning', 'DataBlocked', 'DataRecoveryBlocked']) {
    expect(screen.getByText(warning)).toBeVisible();
    expect(screen.getByText(warning).closest('details')).toBeNull();
  }

  expect(screen.getByRole('button', { name: 'DataAccept' })).toBeDisabled();
});

test.for(['busy', 'uncertain', 'status-error', 'restart-required'])(
  'keeps recovery controls fenced for %s',
  (mode, { expect }) => {
    const value = model({ vi });

    value.state.preview = undefined;
    value.state.status = { state: 'activation-failed', backupId: id, recoveryCopy: true };

    if (mode === 'busy') value.state.busy = true;

    if (mode === 'uncertain') value.state.uncertain = { kind: 'discard' };

    if (mode === 'status-error') {
      value.state.statusReady = false;
      value.state.error = 'read';
    }

    if (mode === 'restart-required')
      value.state.status = { ...value.state.status, state: 'restart-required' };

    supply({ vi }, value);
    render(<DataSettings />);
    expect(screen.getByRole('button', { name: 'DataDiscard' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'DataCreate' })).toBeDisabled();

    if (mode === 'status-error') expect(screen.getByText('DataStatusError')).toBeVisible();

    if (mode === 'busy' || mode === 'uncertain')
      expect(screen.getByRole('button', { name: 'DataDownload' })).toBeDisabled();
  }
);

test('keeps an incompatible backup available for deliberate deletion alone', async ({ expect }) => {
  const value = model({ vi });

  value.state.preview = undefined;
  value.state.backups = [{ ...backup, schemaCompatible: false }];
  supply({ vi }, value);
  render(<DataSettings />);
  expect(screen.getByRole('group', { name: /date:/ })).toHaveAccessibleDescription(
    /DataBackupIncompatible/
  );
  expect(screen.getByRole('button', { name: 'DataDownload' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'DataPreview' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'DataDelete' }));
  let dialog = screen.getByRole('alertdialog');

  expect(within(dialog).getByText(/date:0.001/)).toBeVisible();
  expect(within(dialog).getByText('DataDeleteWarning')).toBeVisible();
  expect(within(dialog).getByRole('button', { name: 'DataDelete' })).toBeDisabled();
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'DeleteConfirmationInstruction' }), {
    target: { value: 'DeleteConfirmationWord' }
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'DataDelete' }));
  dialog = screen.getByRole('alertdialog');
  expect(
    within(dialog).getByRole('textbox', { name: 'DeleteConfirmationInstruction' })
  ).toHaveValue('');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'DeleteConfirmationInstruction' }), {
    target: { value: 'DeleteConfirmationWord' }
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'DataDelete' }));
  expect(value.owner.delete).toHaveBeenCalledWith(id);
});

test('keeps uncertainty visible and acknowledgment disabled until canonical discovery completes', ({
  expect
}) => {
  const value = model({ vi });

  value.state.preview = undefined;
  value.state.uncertain = { kind: 'delete', id };
  value.state.reconciled = false;
  value.state.error = 'read';
  value.state.listReady = false;
  supply({ vi }, value);
  const { rerender } = render(<DataSettings />);

  expect(screen.getByText('DataUncertain')).toBeVisible();
  expect(screen.getByRole('button', { name: 'DataAcknowledge' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'DataRefresh' }));
  expect(value.owner.refresh).toHaveBeenCalledOnce();
  expect(value.owner.acknowledgeUncertain).not.toHaveBeenCalled();
  value.state.reconciled = true;
  supply({ vi }, value);
  rerender(<DataSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'DataAcknowledge' }));
  expect(value.owner.acknowledgeUncertain).toHaveBeenCalledOnce();
});

test('opens the native backup picker from the shared choose-file button', ({ expect }) => {
  const value = model({ vi });

  value.state.preview = undefined;
  supply({ vi }, value);
  render(<DataSettings />);
  const input = within(screen.getByRole('group', { name: 'DataImport' })).getByLabelText(
    'DataImport'
  ) as HTMLInputElement;
  const choose = vi.spyOn(input, 'click').mockImplementation(() => {});

  expect(input).toHaveAttribute('accept', '.studybackup');
  expect(input).toHaveAttribute('tabindex', '-1');
  fireEvent.click(screen.getByRole('button', { name: 'DataChooseFile' }));
  expect(choose).toHaveBeenCalledOnce();
  expect(value.owner.importFile).not.toHaveBeenCalled();
});

test('does not replay a retained receipt as inline operation feedback', ({ expect }) => {
  const value = model({ vi });

  value.state.preview = undefined;
  value.state.submitted = { kind: 'create' };
  value.state.receipt = backup;
  supply({ vi }, value);
  render(<DataSettings />);
  expect(screen.queryByText('DataBackupCreated')).toBeNull();
  expect(screen.queryByText(id)).toBeNull();
  expect(screen.queryByText('workspace.details')).toBeNull();
});

test('keeps the exact restore review visible while pending and closes only after its committed receipt', async ({
  expect
}) => {
  const value = model({ vi });
  const reviewed = value.state.preview!;
  let finish!: () => void;

  vi.mocked(value.owner.accept).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  vi.spyOn(value.owner, 'snapshot').mockImplementation(() => value.state);
  supply({ vi }, value);
  const view = render(<DataSettings />);
  const confirm = screen.getByRole('button', { name: 'DataAccept' });

  fireEvent.click(confirm);
  expect(value.owner.accept).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: 'DataRestoreConfirmationInstruction' }), {
    target: { value: 'DataRestoreConfirmationWord' }
  });
  fireEvent.click(confirm);
  expect(value.owner.accept).toHaveBeenCalledExactlyOnceWith(reviewed);
  value.state = { ...value.state, busy: true, preview: undefined };
  supply({ vi }, value);
  view.rerender(<DataSettings />);
  expect(screen.getByRole('alertdialog', { name: 'DataPreview' })).toBeVisible();
  expect(screen.getByRole('table')).toBeVisible();
  expect(screen.getByRole('textbox')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  value.state = {
    ...value.state,
    busy: false,
    receipt: { state: 'restart-required', backupId: id, recoveryCopy: false }
  };
  supply({ vi }, value);
  await act(async () => finish());
  view.rerender(<DataSettings />);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

test('keeps an uncertain restore visible and fenced until the user returns to recovery', async ({
  expect
}) => {
  const value = model({ vi });
  let finish!: () => void;

  vi.mocked(value.owner.accept).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  vi.spyOn(value.owner, 'snapshot').mockImplementation(() => value.state);
  supply({ vi }, value);
  const view = render(<DataSettings />);

  fireEvent.change(screen.getByRole('textbox', { name: 'DataRestoreConfirmationInstruction' }), {
    target: { value: 'DataRestoreConfirmationWord' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'DataAccept' }));
  value.state = { ...value.state, preview: undefined, uncertain: { kind: 'accept', id } };
  supply({ vi }, value);
  await act(async () => finish());
  view.rerender(<DataSettings />);
  const dialog = screen.getByRole('alertdialog', { name: 'DataPreview' });

  expect(within(dialog).getByText('DataUncertain')).toBeVisible();
  expect(within(dialog).getByRole('button', { name: 'DataAccept' })).toBeDisabled();
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled();
});

test('keeps deletion pending until a new receipt for the exact selected backup is confirmed', async ({
  expect
}) => {
  const value = model({ vi });

  value.state.preview = undefined;
  let finish!: () => void;

  vi.mocked(value.owner.delete).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  vi.spyOn(value.owner, 'snapshot').mockImplementation(() => value.state);
  supply({ vi }, value);
  const view = render(<DataSettings />);

  fireEvent.click(screen.getByRole('button', { name: 'DataDelete' }));
  const dialog = screen.getByRole('alertdialog');

  fireEvent.click(within(dialog).getByRole('button', { name: 'DataDelete' }));
  expect(value.owner.delete).not.toHaveBeenCalled();
  fireEvent.change(within(dialog).getByRole('textbox'), {
    target: { value: 'DeleteConfirmationWord' }
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'DataDelete' }));
  expect(value.owner.delete).toHaveBeenCalledExactlyOnceWith(id);
  value.state = { ...value.state, busy: true };
  supply({ vi }, value);
  view.rerender(<DataSettings />);
  expect(screen.getByRole('alertdialog')).toBeVisible();
  expect(screen.getByRole('textbox')).toBeDisabled();
  value.state = {
    ...value.state,
    busy: false,
    submitted: { kind: 'delete', id },
    receipt: { completed: true }
  };
  supply({ vi }, value);
  await act(async () => finish());
  view.rerender(<DataSettings />);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});
