import { pageVersionIdSchema } from '@study/server/api';
import type { Page } from '@study/server/api';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vite-plus/test';

import type * as Harness from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as __MockType0 from '../document-editing/test-support';
import type * as __MockType1 from './reader';

let authoredPage: typeof __MockType0.authoredPage;

let AuthoredPageReader: typeof __MockType1.AuthoredPageReader;

let rpcHandlersTransport: typeof Harness.rpcHandlersTransport;

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/workspace-preferences.queries.ts', () => ({
      useWorkspacePreferences: () => ({ autosaveIntervalSeconds: 3600 })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/note-workspace/canonical-document-editor', () => ({
      CanonicalDocumentEditor: ({
        document,
        disabled,
        toolbarEnd,
        snapshotId
      }: {
        document: { blocks: { text: string }[] };
        disabled?: boolean;
        toolbarEnd: ReactNode;
        snapshotId: bigint;
      }) => (
        <section aria-label="editor" data-snapshot={String(snapshotId)}>
          {toolbarEnd}
          <textarea
            aria-label="content"
            readOnly={disabled}
            value={document.blocks[0]?.text ?? ''}
            onChange={() => undefined}
          />
        </section>
      )
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/note-workspace/note-page-metadata', () => ({
      PageMetadata: () => null
    }))
  );
  const __mockModule0 = await import('../document-editing/test-support');

  authoredPage = __mockModule0.authoredPage;
  const __mockModule1 = await import('./reader');

  AuthoredPageReader = __mockModule1.AuthoredPageReader;
  // Module mocks reload the client, so the harness must share that fresh RPC context.
  ({ rpcHandlersTransport } = await import('#client/lib/api/testing.tsx'));
});

test.afterEach(() => {
  cleanup();

  vi.clearAllMocks();
});

function mount(
  { vi, render }: Pick<ClientTestContext, 'vi' | 'render'>,
  initialVersion?: string,
  refreshedPage?: Promise<void>
) {
  const current = authoredPage(2n, 'Current text', 30n);
  const old = authoredPage(2n, 'Old text', 20n).version!;
  let value: Page = current;
  const restore = vi.fn(async () => {
    value = authoredPage(2n, 'Old text', 31n);

    return {
      outcome: 'saved' as const,
      submittedVersionId: pageVersionIdSchema.parse(31n),
      currentVersionId: pageVersionIdSchema.parse(31n),
      expectedVersionId: pageVersionIdSchema.parse(30n),
      replayed: false
    };
  });
  const rpc = {
    'pages.get': vi.fn(async () => {
      if (value !== current) await refreshedPage;

      return value;
    }),
    'pages.versions': vi.fn(async () => ({
      items: [current.version!, old],
      nextCursor: null
    })),
    'pages.version': vi.fn(async ({ id }: { id: bigint }) =>
      id === old.id ? old : current.version!
    ),
    'pages.restore': restore
  };

  const harness = rpcHandlersTransport(rpc);

  const view = render(
    <harness.wrapper>
      <AuthoredPageReader id={current.id} initialVersion={initialVersion} />
    </harness.wrapper>
  );

  return { rpc, current, old, view, harness };
}

test('version arrows replace content in the same editor and keep old content read-only', async ({
  expect
}) => {
  mount({ vi, render });
  await screen.findByRole('region', { name: 'editor' });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'NotePreviousVersion' })).toBeEnabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'NotePreviousVersion' }));
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: 'content' })).toHaveValue('Old text')
  );
  expect(screen.getAllByRole('region', { name: 'editor' })).toHaveLength(1);
  expect(screen.getByRole('textbox', { name: 'content' })).toHaveAttribute('readonly');
  expect(screen.getByRole('region', { name: 'editor' })).toHaveAttribute('data-snapshot', '120');
  expect(screen.getByRole('button', { name: 'NotePreviousVersion' })).toBeDisabled();
  const next = screen.getByRole('button', { name: 'NoteNextVersion' });

  await waitFor(() => expect(next).toBeEnabled());
  fireEvent.click(next);
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: 'content' })).toHaveValue('Current text')
  );
  expect(screen.getByRole('textbox', { name: 'content' })).not.toHaveAttribute('readonly');
});

test('an old-version deep link uses the editor and can make that content current', async ({
  expect
}) => {
  const refreshed = Promise.withResolvers<void>();
  const { rpc, old } = mount({ vi, render }, '20', refreshed.promise);

  await screen.findByDisplayValue('Old text');
  fireEvent.click(screen.getByRole('button', { name: 'PageMakeCurrent' }));
  await waitFor(() => expect(rpc['pages.restore']).toHaveBeenCalledTimes(1));
  expect(rpc['pages.restore'].mock.calls[0]).toEqual([
    {
      pageId: 2n,
      expectedVersionId: pageVersionIdSchema.parse(30n),
      restoreVersionId: old.id,
      key: expect.any(String)
    }
  ]);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'PageMakeCurrent' })).toBeNull());
  refreshed.resolve();
  await waitFor(() => {
    expect(screen.getByRole('textbox', { name: 'content' })).toHaveValue('Old text');
    expect(screen.getByRole('textbox', { name: 'content' })).not.toHaveAttribute('readonly');
  });
});

test('updates the selected version when the deep link changes in place', async ({ expect }) => {
  const { current, view, harness } = mount({ vi, render }, '20');

  await screen.findByDisplayValue('Old text');
  view.rerender(
    <harness.wrapper>
      <AuthoredPageReader id={current.id} initialVersion="30" />
    </harness.wrapper>
  );
  await screen.findByDisplayValue('Current text');
  expect(screen.getByRole('textbox', { name: 'content' })).not.toHaveAttribute('readonly');
});
