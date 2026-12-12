import { catalogs } from '@study/localization';
import { StudyError } from '@study/server/api';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import {
  importedSource,
  locationIs,
  materialRpc,
  mountLibraryRoute
} from '../material-library/test/support';

async function openDeletion(
  { screen }: Pick<ClientTestContext, 'screen'>,
  user: ReturnType<ClientTestContext['userEvent']['setup']>
) {
  await user.click(await screen.findByRole('button', { name: catalogs.english.MediaActions }));
  await user.click(
    await screen.findByRole('menuitem', { name: catalogs.english.SourceDeleteTitle })
  );

  return screen.findByRole('alertdialog');
}

test('previews source revisions and requires its exact name before deleting while preserving unrelated authored content', async ({
  expect
}) => {
  const rpc = materialRpc({ vi });

  rpc['sources.delete'].mockImplementation(async () => {
    rpc['sources.get'].mockRejectedValue(new StudyError('not_found', 'Deleted'));

    return true;
  });
  const { router } = mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/sources/7?sourceRevision=1&sourceSnapshot=1101',
    rpc
  );

  const user = userEvent.setup();
  const dialog = await openDeletion({ screen }, user);

  expect(
    await within(dialog).findByText(`${catalogs.english.SourceDeleteRevisions}: 1`)
  ).toBeInTheDocument();
  expect(within(dialog).getByText(catalogs.english.SourceDeleteHelp)).toBeInTheDocument();
  const confirm = within(dialog).getByRole('button', {
    name: catalogs.english.SourceDeleteConfirm
  });

  expect(confirm).toBeDisabled();
  const name = within(dialog).getByRole('textbox', { name: catalogs.english.SourceDeleteName });

  await waitFor(() => expect(name).toBeEnabled());
  await user.type(name, importedSource.name);
  await user.click(confirm);
  await locationIs({ waitFor }, router, '/notes');
  expect(rpc['sources.delete']).toHaveBeenCalledExactlyOnceWith({ id: importedSource.id });
  expect(rpc['sources.find']).not.toHaveBeenCalled();
});

test('keeps exact input pins visible and disables deletion without hiding retained source content', async ({
  expect
}) => {
  const rpc = materialRpc({ vi });

  rpc['sources.previewDeletion'].mockResolvedValue({
    sourceId: importedSource.id,
    name: importedSource.name,
    revisionCount: 2n,
    extractionCount: 3n,
    blockedBy: ['exact_inputs', 'image_assets'],
    retainedCopies: 'authored_outputs_and_raw_note_records'
  });
  mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/sources/7?sourceRevision=1&sourceSnapshot=1101',
    rpc
  );
  const user = userEvent.setup();
  const dialog = await openDeletion({ screen }, user);

  expect(
    await within(dialog).findByText(catalogs.english.SourceDeleteExactPins)
  ).toBeInTheDocument();
  expect(within(dialog).getByText(catalogs.english.SourceDeleteImagePins)).toBeInTheDocument();
  expect(
    within(dialog).getByRole('textbox', { name: catalogs.english.SourceDeleteName })
  ).toBeDisabled();
  expect(
    within(dialog).getByRole('button', { name: catalogs.english.SourceDeleteConfirm })
  ).toBeDisabled();
  await user.click(within(dialog).getByRole('button', { name: catalogs.english.Cancel }));
  expect(screen.getByText('Historical extraction')).toBeInTheDocument();
  expect(rpc['sources.delete']).not.toHaveBeenCalled();
});

test('recovers a lost deletion response through durable source absence and returns to Notes', async ({
  expect
}) => {
  const rpc = materialRpc({ vi });

  rpc['sources.delete'].mockRejectedValue(new StudyError('transient', 'Lost response'));
  rpc['sources.find'].mockImplementation(async () => {
    rpc['sources.get'].mockRejectedValue(new StudyError('not_found', 'Deleted'));

    return null;
  });
  const { router } = mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/sources/7?sourceRevision=1&sourceSnapshot=1101',
    rpc
  );
  const user = userEvent.setup();
  const dialog = await openDeletion({ screen }, user);
  const name = within(dialog).getByRole('textbox', { name: catalogs.english.SourceDeleteName });

  await waitFor(() => expect(name).toBeEnabled());
  await user.type(name, importedSource.name);
  await user.click(
    within(dialog).getByRole('button', { name: catalogs.english.SourceDeleteConfirm })
  );
  await locationIs({ waitFor }, router, '/notes');
  expect(rpc['sources.find']).toHaveBeenCalledExactlyOnceWith({ id: importedSource.id });
  expect(rpc['sources.delete']).toHaveBeenCalledTimes(1);
});
