import { catalogs } from '@study/localization';
import {
  StudyError,
  materialDeletionPreviewSchema,
  materialDeletionSchema,
  materialVersionDetailSchema,
  materialVersionSummarySchema,
  defaultWorkspacePreferences
} from '@study/server/api';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { StudyClient } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { materialId, versionId } from './identity';
import { learningVersion, materialRpc, mountLibraryRoute } from './test/support';

test('rejects a foreign Material version before rendering extraction or exposing its original', async ({
  expect
}) => {
  const rpc = materialRpc({ vi });

  rpc['materials.version'].mockReturnValue(Promise.resolve(learningVersion(101n, 99n)));
  mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/materials/41?version=101', rpc);
  expect(await within(await screen.findByRole('main')).findByRole('alert')).toHaveTextContent(
    catalogs.english.ReaderUnavailable
  );
  expect(screen.queryByText(/Historical extraction/)).toBeNull();
  expect(screen.queryByText(/Current extraction 41/)).toBeNull();
  expect(screen.queryByRole('button', { name: catalogs.english.ReaderOriginal })).toBeNull();
  expect(rpc['materials.version']).toHaveBeenCalledExactlyOnceWith({
    id: versionId('101')
  });
  expect(rpc['sources.sourceExport']).not.toHaveBeenCalled();
});

test('loads history only on opening, refreshes the bounded prefix and preserves collection on selection', async ({
  expect
}) => {
  const rpc = materialRpc({ vi });
  const decode = (value: unknown) => materialVersionSummarySchema.parse(value);
  const current = decode(learningVersion(102n));
  const old = decode({ ...learningVersion(), availability: 'unavailable' });

  rpc['materials.versions']
    .mockReturnValueOnce(Promise.resolve({ items: [current], nextCursor: versionId('102') }))
    .mockReturnValueOnce(Promise.resolve({ items: [current, old], nextCursor: null }));
  rpc['materials.version'].mockImplementation(({ id }) =>
    id === versionId('101')
      ? Promise.reject(new StudyError('not_found', 'Historical version unavailable'))
      : Promise.resolve(learningVersion(102n, 41n, 'Current extraction 41'))
  );
  const { router } = mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/materials/41?project=3',
    rpc
  );
  const user = userEvent.setup();

  await screen.findByText(/Current extraction 41/);
  expect(rpc['materials.versions']).not.toHaveBeenCalled();
  const summary = screen.getByText(catalogs.english.ReaderHistory);

  expect(summary.closest('details')).not.toHaveAttribute('open');
  await user.click(summary);
  await screen.findByRole('link', {
    name: new RegExp(`${catalogs.english.ReaderVersion} 2`)
  });
  await user.click(screen.getByRole('button', { name: catalogs.english.LibraryMore }));
  const historic = await screen.findByRole('link', {
    name: new RegExp(`${catalogs.english.ReaderVersion} 1`)
  });

  expect(historic).toHaveTextContent(catalogs.english.ReaderUnavailable);
  expect(rpc['materials.versions']).toHaveBeenNthCalledWith(1, {
    materialId: materialId('41'),
    cursor: undefined,
    limit: 30
  });
  expect(rpc['materials.versions']).toHaveBeenNthCalledWith(2, {
    materialId: materialId('41'),
    cursor: undefined,
    limit: 60
  });
  await user.click(historic);
  expect(await within(await screen.findByRole('main')).findByRole('alert')).toHaveTextContent(
    catalogs.english.ReaderUnavailable
  );
  expect(router.state.location.search).toMatchObject({ project: '3', version: '101' });
  expect(screen.queryByText(/Current extraction 41/)).toBeNull();
  expect(rpc['sources.sourceExport']).not.toHaveBeenCalled();
});

test('preserves the collection while moving from historical to current content', async ({
  expect
}) => {
  const { router } = mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/materials/41?project=3&version=101'
  );

  await screen.findByText(/Historical extraction/);
  await userEvent.setup().click(screen.getByRole('link', { name: catalogs.english.ReaderCurrent }));
  await screen.findByText(/Current extraction 41/);
  expect(router.state.location.search).toMatchObject({ project: '3', version: '102' });
});

test('opens deletion through reader Actions and recovers accepted cleanup after the reader becomes fenced', async ({
  expect
}) => {
  const preview = materialDeletionPreviewSchema.parse({
    materialId: 41n,
    token: 'delete-preview',
    descendants: [],
    materials: [{ materialId: 41n, versionIds: [102n], unavailable: false }],
    missingEvidence: 'exact_deleted_input_versions',
    versionIds: [102n],
    references: [],
    sourceIds: [],
    sharedImageSourceIds: [],
    noteIds: [],
    retainedMessageCitationCount: 0,
    privateRequestIds: [],
    retainedCopies: 'unselected_materials_and_published_messages_including_recordings'
  });
  const operation = materialDeletionSchema.parse({
    materialId: 41n,
    operationId: 'delete-41',
    materialIds: [41n],
    status: 'pending',
    phase: 'retired',
    attempt: 1,
    errorKind: null,
    completedAt: null
  });
  const rpc = {
    ...materialRpc({ vi }),
    'materials.previewDeletion': vi
      .fn<StudyClient['materials.previewDeletion']>()
      .mockReturnValue(Promise.resolve(preview)),
    'materials.requestDeletion': vi
      .fn<StudyClient['materials.requestDeletion']>()
      .mockReturnValue(Promise.resolve(operation))
  };

  rpc['materials.deletion'].mockReturnValue(Promise.resolve(operation));
  mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/materials/41', rpc);
  const user = userEvent.setup();

  await screen.findByText(/Current extraction 41/);
  const actions = screen.getByText(catalogs.english.ReaderActions, { selector: 'summary' });

  expect(actions.closest('details')).not.toHaveAttribute('open');
  await user.click(actions);
  expect(actions.closest('details')).toHaveAttribute('open');
  await user.click(screen.getByRole('button', { name: catalogs.english.PageDelete }));
  const dialog = within(await screen.findByRole('dialog', { name: catalogs.english.PageDelete }));

  expect(rpc['materials.requestDeletion']).not.toHaveBeenCalled();
  await user.click(dialog.getByRole('button', { name: catalogs.english.PagePreview }));
  await dialog.findByRole('button', { name: catalogs.english.PageConfirmDelete });
  expect(rpc['materials.previewDeletion']).toHaveBeenCalledExactlyOnceWith({
    materialId: materialId('41')
  });
  expect(rpc['materials.requestDeletion']).not.toHaveBeenCalled();
  // Accepted deletion retires content before the next live reader snapshot.
  rpc['materials.get'].mockRejectedValue(new StudyError('not_found', 'Retired'));
  await user.click(dialog.getByRole('button', { name: catalogs.english.PageConfirmDelete }));
  const confirmation = within(await screen.findByRole('alertdialog'));

  await user.type(confirmation.getByRole('textbox'), catalogs.english.DeleteConfirmationWord);
  await user.click(confirmation.getByRole('button', { name: catalogs.english.PageConfirmDelete }));
  const recovery = within(await screen.findByRole('region', { name: catalogs.english.PageDelete }));

  await recovery.findByText(catalogs.english.PageCleanupPending);
  expect(screen.queryByText(/Current extraction 41/)).toBeNull();
  expect(rpc['materials.requestDeletion']).toHaveBeenCalledExactlyOnceWith({
    materialId: materialId('41'),
    token: 'delete-preview'
  });
  rpc['materials.deletion'].mockReturnValue(
    Promise.resolve({ ...operation, status: 'completed', phase: 'completed', completedAt: 2n })
  );
  await user.click(recovery.getByRole('button', { name: catalogs.english.LibraryRefresh }));
  await recovery.findByText(catalogs.english.PageCleanupCompleted);
  expect(rpc['materials.requestDeletion']).toHaveBeenCalledTimes(1);
  expect(rpc['materials.retryDeletion']).not.toHaveBeenCalled();
  fireEvent.contextMenu(recovery.getByText(catalogs.english.PageCleanupCompleted));
  expect(
    await screen.findByRole('menuitem', { name: catalogs.english.LibraryRefresh })
  ).toBeEnabled();
  expect(screen.queryByRole('menuitem', { name: catalogs.english.PageRetryCleanup })).toBeNull();
});

test('reports structure loss when exporting flashcards as CSV', async ({ expect }) => {
  const rpc = materialRpc({ vi });

  rpc['settings.workspacePreferences'].mockReturnValue(
    Promise.resolve({ ...defaultWorkspacePreferences, defaultExportFormat: 'csv' })
  );
  rpc['materials.version'].mockReturnValue(
    Promise.resolve(
      materialVersionDetailSchema.parse({
        ...learningVersion(),
        kind: 'flashcards',
        content: { kind: 'flashcards', cards: [] }
      })
    )
  );
  rpc['materials.exportMaterialVersion'].mockReturnValue(
    Promise.resolve({
      versionId: versionId('101'),
      format: 'csv',
      filename: 'cards.csv',
      mediaType: 'text/csv; charset=utf-8',
      bytes: new Uint8Array(new TextEncoder().encode('cardId,front,back')),
      omissions: [{ code: 'csv_structure' }]
    })
  );
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:csv-export');

  try {
    mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/materials/41?version=101', rpc);
    const button = await screen.findByRole('button', {
      name: catalogs.english.ExportDownload
    });

    await waitFor(() =>
      expect(
        screen.getByRole('combobox', { name: catalogs.english.ExportFormat })
      ).toHaveTextContent(catalogs.english.ExportCsv)
    );
    await userEvent.click(button);
    expect(await screen.findByText(catalogs.english.ExportOmitCsv)).toBeInTheDocument();
    expect(rpc['materials.exportMaterialVersion']).toHaveBeenCalledWith({
      id: versionId('101'),
      format: 'csv'
    });
  } finally {
    download.mockRestore();
    create.mockRestore();
  }
});

test('right-clicking a historical version offers copy, export, current version and lifecycle actions', async ({
  expect
}) => {
  const rpc = materialRpc({ vi });

  rpc['materials.exportMaterialVersion'].mockReturnValue(
    Promise.resolve({
      versionId: versionId('101'),
      format: 'csv',
      filename: 'cards.csv',
      mediaType: 'text/csv; charset=utf-8',
      bytes: new Uint8Array(new TextEncoder().encode('cardId,front,back')),
      omissions: [{ code: 'csv_structure' }]
    })
  );
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:csv-export');
  const user = userEvent.setup();

  try {
    mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/materials/41?version=101', rpc);
    fireEvent.contextMenu(await screen.findByText(/Historical extraction/));
    expect(await screen.findByRole('menuitem', { name: catalogs.english.Copy })).toBeVisible();
    expect(
      screen.getByRole('menuitem', { name: catalogs.english.ContextMenuCurrentVersion })
    ).toHaveAttribute('href', expect.stringContaining('version=102'));
    expect(screen.getByRole('menuitem', { name: catalogs.english.PagePrune })).toBeVisible();
    await user.click(screen.getByRole('menuitem', { name: catalogs.english.ContextMenuExportAs }));
    fireEvent.click(await screen.findByRole('menuitem', { name: catalogs.english.ExportCsv }));
    expect(await screen.findByText(catalogs.english.ExportOmitCsv)).toBeInTheDocument();

    fireEvent.contextMenu(screen.getByText(/Historical extraction/));
    await user.click(await screen.findByRole('menuitem', { name: catalogs.english.PageDelete }));
    expect(
      await screen.findByRole('dialog', { name: catalogs.english.PageDelete })
    ).toBeInTheDocument();
  } finally {
    download.mockRestore();
    create.mockRestore();
  }
});
