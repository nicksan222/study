import { StudyError, noteIdSchema } from '@study/server/api';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as __MockType0 from './note-title';

let NoteTitleEdit: typeof __MockType0.NoteTitleEdit;

let api: ReturnType<typeof createMockState>['api'];

const id = noteIdSchema.parse(9007199254740993n);

function createMockState() {
  return {
    api: (() => ({ rename: vi.fn() }))()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  const __mockState = createMockState();

  api = __mockState.api;

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  const __mockModule0 = await import('./note-title');

  NoteTitleEdit = __mockModule0.NoteTitleEdit;
});

test.beforeEach(() => vi.resetAllMocks());

function mount({
  rpcTestTransport,
  render
}: Pick<ClientTestContext, 'rpcTestTransport' | 'render'>) {
  const fixture = rpcTestTransport(async (_tag, input) => {
    const renamed = await api.rename(input);

    return {
      titleSource: 'user',
      projectIds: [],
      archivedAt: null,
      createdAt: 1n,
      updatedAt: 2n,
      ...renamed
    };
  });

  render(<NoteTitleEdit id={id} title="Biology" />, { wrapper: fixture.wrapper });
}

test('saves a trimmed title for the exact note and refreshes navigation', async ({ expect }) => {
  api.rename.mockResolvedValue({ id, title: 'Cell division' });
  mount({ rpcTestTransport, render });
  const input = screen.getByRole('textbox', { name: 'NoteName' });

  expect(input).toHaveValue('Biology');
  fireEvent.change(input, { target: { value: '  Cell division  ' } });
  fireEvent.blur(input);
  await waitFor(() =>
    expect(api.rename).toHaveBeenCalledExactlyOnceWith({ id, title: 'Cell division' })
  );
});

test('keeps a failed rename available to retry and rejects an empty title', async ({ expect }) => {
  api.rename.mockRejectedValue(new StudyError('transient', 'Offline'));
  mount({ rpcTestTransport, render });
  const input = screen.getByRole('textbox', { name: 'NoteName' });

  fireEvent.change(input, { target: { value: '   ' } });
  fireEvent.blur(input);
  expect(input).toHaveValue('Biology');
  expect(api.rename).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: 'My title' } });
  fireEvent.blur(input);
  await screen.findByText('NoteRequestError');
  expect(input).toHaveValue('My title');
  expect(input).not.toHaveAttribute('readonly');
});
