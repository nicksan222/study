import { catalogs } from '@study/localization';
import { contentSnapshotIdSchema, projectIdSchema, StudyError } from '@study/server/api';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { importedSource, materialRpc } from '../material-library/test/support';
import { NoteSourcesPanel } from './note-sources-panel';
import { openMaterial } from './note-sources.queries';

const project = projectIdSchema.parse(1n);

const copy = catalogs.english;

const quote = { name: copy.NoteSourcesQuote };

test.afterEach(() => {
  cleanup();
  openMaterial(String(project)).set(undefined);
});

function mount(rpc: ReturnType<typeof materialRpc>) {
  const onQuote = vi.fn();
  const harness = rpcHandlersTransport(rpc);

  render(
    <harness.wrapper>
      <NoteSourcesPanel project={project} onQuote={onQuote} />
    </harness.wrapper>
  );

  return { onQuote };
}

function withMaterial() {
  const rpc = materialRpc({ vi });

  rpc['sources.list'].mockResolvedValue({ items: [importedSource], next: null });
  rpc['sources.currentExtraction'].mockReturnValue(
    rpc['sources.extraction']({
      sourceId: importedSource.id,
      revision: 1n,
      snapshotId: contentSnapshotIdSchema.parse(101n)
    })
  );

  return rpc;
}

test('quotes the selected passage and keeps the material open', async ({ expect }) => {
  const user = userEvent.setup();
  const { onQuote } = mount(withMaterial());

  await user.click(await screen.findByRole('button', { name: importedSource.name }));

  const passage = await screen.findByText('Historical extraction');

  expect(screen.getByRole('button', quote)).toBeDisabled();
  document.getSelection()?.selectAllChildren(passage);
  fireEvent(document, new Event('selectionchange'));
  await user.click(screen.getByRole('button', quote));
  expect(onQuote).toHaveBeenCalledExactlyOnceWith({
    text: 'Historical extraction',
    source: importedSource.name
  });
  expect(screen.getByText(copy.NoteSourcesQuoted)).toBeVisible();

  cleanup();
  mount(withMaterial());
  expect(await screen.findByText('Historical extraction')).toBeVisible();
  await user.click(screen.getByRole('button', { name: copy.NoteSourcesBack }));
  expect(await screen.findByRole('button', { name: importedSource.name })).toBeVisible();
});

test('a selection outside the material cannot be quoted', async ({ expect }) => {
  const user = userEvent.setup();

  mount(withMaterial());
  await user.click(await screen.findByRole('button', { name: importedSource.name }));
  await screen.findByText('Historical extraction');
  document.getSelection()?.selectAllChildren(screen.getByText(copy.NoteSourcesQuoteHint));
  fireEvent(document, new Event('selectionchange'));
  expect(screen.getByRole('button', quote)).toBeDisabled();
});

test('a note without a subject reads the materials of every subject', async ({ expect }) => {
  const rpc = withMaterial();
  const harness = rpcHandlersTransport(rpc);

  render(
    <harness.wrapper>
      <NoteSourcesPanel />
    </harness.wrapper>
  );
  expect(await screen.findByRole('button', { name: importedSource.name })).toBeVisible();
  expect(rpc['sources.list'].mock.lastCall?.[0]).toMatchObject({ uploadedFor: null });
});

test('a note without a subject offers the subjects when there are no materials', async ({
  expect,
  renderInRouter
}) => {
  const harness = rpcHandlersTransport(materialRpc({ vi }));

  renderInRouter(
    <harness.wrapper>
      <NoteSourcesPanel />
    </harness.wrapper>
  );
  expect(await screen.findByRole('link', { name: copy.AllProjects })).toHaveAttribute(
    'href',
    '/projects'
  );
});

test('a failed list can be read again', async ({ expect }) => {
  const rpc = withMaterial();

  rpc['sources.list'].mockRejectedValueOnce(new StudyError('invalid_input', 'Unreadable'));
  mount(rpc);
  await userEvent.setup().click(await screen.findByRole('button', { name: copy.Retry }));
  expect(await screen.findByRole('button', { name: importedSource.name })).toBeVisible();
});
