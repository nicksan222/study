import { catalogs } from '@study/localization';
import {
  automaticProjectIcon,
  executionIdSchema,
  projectIdSchema,
  sourceSchema
} from '@study/server/api';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import type { StudyClient } from '#client/lib/api/testing.tsx';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { importedSource, materialRpc, mountLibraryRoute } from '../material-library/test/support';

const copy = catalogs.english;

test.afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('right-clicking an open source copies its link, downloads its pinned original and deletes through the confirmation', async ({
  expect
}) => {
  const rpc = materialRpc({ vi });

  rpc['sources.exportRevision'].mockResolvedValue({
    sourceId: importedSource.id,
    revision: 1n,
    name: importedSource.name,
    mime: importedSource.mime,
    bytes: new Uint8Array([60, 112, 62])
  });
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:original');
  mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/sources/7?project=3&sourceRevision=1&sourceSnapshot=1101',
    rpc
  );
  const user = userEvent.setup();
  const content = await screen.findByText('Historical extraction');

  fireEvent.contextMenu(content);
  expect(await screen.findByRole('menuitem', { name: copy.ReaderOriginal })).toBeEnabled();
  expect(screen.getByRole('menuitem', { name: copy.MaterialCopyToPages })).toBeEnabled();
  expect(screen.queryByRole('menuitem', { name: copy.ContextMenuOpen })).toBeNull();
  expect(screen.queryByRole('menuitem', { name: copy.UploadedMaterialsRetry })).toBeNull();
  await user.click(screen.getByRole('menuitem', { name: copy.Copy }));
  fireEvent.click(await screen.findByRole('menuitem', { name: copy.CopyLink }));
  expect(await screen.findByText(copy.MaterialCopied)).toBeInTheDocument();
  expect(await navigator.clipboard.readText()).toMatch(/\/projects\/3\/sources\/7$/);

  fireEvent.contextMenu(content);
  await user.click(await screen.findByRole('menuitem', { name: copy.ReaderOriginal }));
  await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());

  fireEvent.contextMenu(content);
  await user.click(await screen.findByRole('menuitem', { name: copy.SourceDeleteTitle }));
  const dialog = within(await screen.findByRole('alertdialog'));

  expect(dialog.getByText(copy.SourceDeleteHelp)).toBeInTheDocument();
  expect(rpc['sources.delete']).not.toHaveBeenCalled();
});

const biology = {
  id: projectIdSchema.parse(3n),
  name: 'Biology',
  examOn: null,
  createdAt: 0n,
  updatedAt: 0n,
  icon: automaticProjectIcon
};

const failedUpload = sourceSchema.parse({
  id: 8n,
  name: 'lecture.txt',
  kind: 'text',
  mime: 'text/plain',
  origin: 'import',
  projectId: 3n,
  projectName: 'Biology',
  sizeBytes: 3n,
  sha256: new Uint8Array(),
  uri: null,
  createdAt: 1n
});

test('a failed upload row opens, retries extraction, and its list offers another upload', async ({
  expect
}) => {
  const requestProcessing = vi.fn<StudyClient['sources.requestProcessing']>();
  const rpc = {
    ...materialRpc({ vi }),
    'sources.requestProcessing': requestProcessing,
    'sources.sourceProcessing': vi.fn<StudyClient['sources.sourceProcessing']>().mockResolvedValue({
      sourceId: failedUpload.id,
      revision: 1,
      requestId: 'request-1',
      documentId: null,
      publishedRequestId: null,
      requestedAtMs: 1
    }),
    'workflows.executions': vi.fn<StudyClient['workflows.executions']>().mockResolvedValue({
      items: [
        {
          id: executionIdSchema.parse('ingestion'),
          workflow: 'sources.ingestion',
          correlationId: 'request-1',
          status: 'completed',
          outcome: 'failure',
          failureKind: 'internal',
          configurationWaitReason: null,
          canCancel: false,
          createdAtMs: 10n,
          updatedAtMs: 11n
        }
      ],
      next: null
    })
  };

  rpc['sources.list'].mockResolvedValue({ items: [failedUpload], next: null });
  rpc['projects.list'].mockResolvedValue({ items: [biology], next: null });
  mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/uploads?project=3', rpc);
  const list = await screen.findByRole('navigation', { name: copy.UploadedMaterials });
  const row = await within(list).findByRole('link', { name: failedUpload.name });

  fireEvent.contextMenu(row);
  expect(await screen.findByRole('menuitem', { name: copy.ContextMenuOpen })).toHaveAttribute(
    'href',
    '/projects/3/sources/8?fromUploads=1'
  );
  expect(screen.getByRole('menuitem', { name: copy.SourceDeleteTitle })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: copy.UploadedMaterialsAdd })).toBeNull();
  await userEvent
    .setup()
    .click(await screen.findByRole('menuitem', { name: copy.UploadedMaterialsRetry }));
  await vi.waitFor(() =>
    expect(requestProcessing).toHaveBeenCalledWith({ id: failedUpload.id, expectedRevision: 1 })
  );

  fireEvent.contextMenu(list);
  expect(await screen.findByRole('menuitem', { name: copy.UploadedMaterialsAdd })).toBeEnabled();
  expect(screen.queryByRole('menuitem', { name: copy.UploadedMaterialsRetry })).toBeNull();
});
