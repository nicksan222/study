import { noteSchema } from '@study/server/api';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as __MockType0 from './merge';

let NoteMergeDialog: typeof __MockType0.NoteMergeDialog;

let api: ReturnType<typeof createMockState>['api'];

function createMockState() {
  return {
    api: (() => ({ merge: vi.fn(), navigate: vi.fn() }))()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  const __mockState = createMockState();

  api = __mockState.api;

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  moduleMocks.use(vi.doMock('@tanstack/react-router', () => ({ useNavigate: () => api.navigate })));
  const __mockModule0 = await import('./merge');

  NoteMergeDialog = __mockModule0.NoteMergeDialog;
});

test.afterEach(() => cleanup());

test('retries the reviewed note set with the same merge identity and opens the committed result', async ({
  expect
}) => {
  const note = noteSchema.parse({
    id: 3n,
    title: 'Combined',
    titleSource: 'provisional',
    projectIds: [],
    archivedAt: null,
    createdAt: 1n,
    updatedAt: 1n
  });
  const first = noteSchema.parse({ ...note, id: 1n, title: 'First' });
  const second = noteSchema.parse({ ...note, id: 2n, title: 'Second' });
  const { wrapper: Provider } = rpcTestTransport(async (_tag, input) => api.merge(input));
  const onMerged = vi.fn();
  const onOpenChange = vi.fn();

  api.merge.mockRejectedValueOnce(new Error('Lost response')).mockResolvedValueOnce(note);

  try {
    render(
      <Provider>
        <NoteMergeDialog notes={[first, second]} onMerged={onMerged} onOpenChange={onOpenChange} />
      </Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'NoteMerge' }));
    await screen.findByText('NoteActionErrorTitle');
    expect(onMerged).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'NoteMerge' }));
    await waitFor(() => expect(onMerged).toHaveBeenCalledOnce());
    expect(api.merge).toHaveBeenCalledTimes(2);
    expect(api.merge.mock.calls[0]![0]).toEqual(api.merge.mock.calls[1]![0]);
    expect(api.merge.mock.calls[0]![0].noteIds).toEqual([1n, 2n]);
    expect(api.navigate).toHaveBeenCalledWith({
      to: '/notes/$noteId',
      params: { noteId: note.id },
      search: {}
    });
  } finally {
    cleanup();
  }
});
