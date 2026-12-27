import { integrationImportIdSchema } from '@study/server/api';
import type { IntegrationImport } from '@study/server/api';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi, test } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';

import { IntegrationsSettings } from './index';
import { useIntegrations } from './use-integrations';

function createApi() {
  return {
    imports: vi.fn(),
    providers: vi.fn(),
    projects: vi.fn(),
    start: vi.fn(),
    cancel: vi.fn(),
    preview: vi.fn()
  };
}

let api: ReturnType<typeof createApi>;

test.beforeEach(() => {
  api = createApi();
});

function fixture({ rpcTestTransport }: Pick<ClientTestContext, 'rpcTestTransport'>) {
  return rpcTestTransport(async (tag, input) => {
    if (tag === 'integrations.imports') return api.imports();

    if (tag === 'integrations.providers') return api.providers();

    if (tag === 'projects.list') return api.projects();

    if (tag === 'integrations.startImport') return api.start(input);

    if (tag === 'integrations.cancelImport') return api.cancel(input);

    if (tag === 'integrations.previewImport') return api.preview(input);

    throw new Error(tag);
  });
}

function previewState(): IntegrationImport {
  return {
    id: integrationImportIdSchema.parse('00000000-0000-4000-8000-000000000001'),
    providerId: 'obsidian',
    sourceKey: 'Biology',
    status: 'preview',
    attempt: 0,
    projectId: null,
    errorKind: null,
    createdAtMs: 1,
    warnings: [],
    items: [
      { key: 'A.md', title: 'A', status: 'pending', noteId: null, errorKind: null },
      { key: 'B.md', title: 'B', status: 'pending', noteId: null, errorKind: null }
    ]
  };
}

test('retains the reviewed import identity and exclusions when a start response is lost', async ({
  expect
}) => {
  const state = previewState();

  api.imports.mockResolvedValue([state]);
  api.providers.mockResolvedValue([
    { id: 'obsidian', capabilities: ['import'], source: { kind: 'folder' } }
  ]);
  api.projects.mockResolvedValue({ items: [], next: null });
  api.start.mockRejectedValue(new Error('Response lost'));
  const client = fixture({ rpcTestTransport });
  const { result, unmount } = renderHook(useIntegrations, {
    wrapper: ({ children }: { children: ReactNode }) => <client.wrapper>{children}</client.wrapper>
  });

  try {
    await waitFor(() => expect(result.current.imports.isSuccess).toBe(true));
    act(() => result.current.openRun(state));
    act(() => result.current.setExcluded(new Set(['B.md'])));
    act(() => result.current.act(state, 'start'));
    await waitFor(() => expect(result.current.action.isError).toBe(true));
    expect(result.current.run?.id).toBe(state.id);
    expect(result.current.excluded).toEqual(new Set(['B.md']));
    expect(api.start).toHaveBeenCalledWith({
      id: state.id,
      excludedKeys: ['B.md'],
      projectId: undefined
    });
    expect(api.preview).not.toHaveBeenCalled();
  } finally {
    unmount();
  }
});

test.for([
  { attempt: 0, resumable: false },
  { attempt: 1, resumable: true }
])(
  'only offers resume for a confirmed cancelled import, attempt $attempt',
  async ({ attempt, resumable }, { expect }) => {
    const state = { ...previewState(), status: 'cancelled' as const, attempt };

    api.imports.mockResolvedValue([state]);
    api.providers.mockResolvedValue([
      { id: 'obsidian', capabilities: ['import'], source: { kind: 'folder' } }
    ]);
    api.projects.mockResolvedValue({ items: [], next: null });
    const client = fixture({ rpcTestTransport });
    const view = render(
      <client.wrapper>
        <IntegrationsSettings onOpenNote={vi.fn()} />
      </client.wrapper>
    );

    try {
      fireEvent.click(await screen.findByRole('button', { name: /^Biology/ }));
      await screen.findByRole('heading', { name: 'Biology' });
      expect(screen.queryByRole('button', { name: 'Resume import' }) !== null).toBe(resumable);
      expect(
        screen.queryByText(
          'Completed notes are kept. Resume this import to continue the remaining notes.'
        ) !== null
      ).toBe(resumable);
    } finally {
      view.unmount();
    }
  }
);
