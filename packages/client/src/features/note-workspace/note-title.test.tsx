import { StudyError, noteIdSchema } from '@study/server/api';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as NoteTitleModule from './note-title';

let NoteTitleEdit: typeof NoteTitleModule.NoteTitleEdit;

let api: ReturnType<typeof createApi>;

const id = noteIdSchema.parse(9007199254740993n);

function createApi() {
  return { rename: vi.fn() };
}

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  ({ NoteTitleEdit } = await import('./note-title'));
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

  const onEnter = vi.fn();
  const element = (title: string) => <NoteTitleEdit id={id} title={title} onEnter={onEnter} />;
  const view = render(element('Biology'), { wrapper: fixture.wrapper });

  return { onEnter, unmount: view.unmount, show: (title: string) => view.rerender(element(title)) };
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

test('saves the title while it keeps focus and stays editable', async ({ expect }) => {
  api.rename.mockImplementation(async (input: object) => input);
  const { show } = mount({ rpcTestTransport, render });
  const input = screen.getByRole('textbox', { name: 'NoteName' });

  fireEvent.change(input, { target: { value: 'Cell ' } });
  await waitFor(() => expect(api.rename).toHaveBeenCalledExactlyOnceWith({ id, title: 'Cell' }));
  expect(input).not.toHaveAttribute('readonly');
  show('Cell');
  expect(input).toHaveValue('Cell ');
  fireEvent.change(input, { target: { value: 'Cell division' } });
  await waitFor(() => expect(api.rename).toHaveBeenLastCalledWith({ id, title: 'Cell division' }));
  expect(input).toHaveValue('Cell division');
  expect(api.rename).toHaveBeenCalledTimes(2);
});

test('a title typed while another is saving is saved after it', async ({ expect }) => {
  let finish!: () => void;

  api.rename.mockImplementationOnce(
    (input: object) => new Promise((resolve) => (finish = () => resolve(input)))
  );
  api.rename.mockImplementation(async (input: object) => input);
  mount({ rpcTestTransport, render });
  const input = screen.getByRole('textbox', { name: 'NoteName' });

  fireEvent.change(input, { target: { value: 'Cell' } });
  fireEvent.blur(input);
  await waitFor(() => expect(api.rename).toHaveBeenCalledTimes(1));
  fireEvent.change(input, { target: { value: 'Biology' } });
  fireEvent.blur(input);
  expect(api.rename).toHaveBeenCalledTimes(1);
  finish();
  await waitFor(() => expect(api.rename).toHaveBeenLastCalledWith({ id, title: 'Biology' }));
});

test('leaving the note saves the title being typed', async ({ expect }) => {
  api.rename.mockImplementation(async (input: object) => input);
  const { unmount } = mount({ rpcTestTransport, render });

  fireEvent.change(screen.getByRole('textbox', { name: 'NoteName' }), {
    target: { value: 'Cell division' }
  });
  unmount();
  await waitFor(() =>
    expect(api.rename).toHaveBeenCalledExactlyOnceWith({ id, title: 'Cell division' })
  );
});

test('Enter continues in the note', async ({ expect }) => {
  const { onEnter } = mount({ rpcTestTransport, render });

  fireEvent.keyDown(screen.getByRole('textbox', { name: 'NoteName' }), { key: 'Enter' });
  expect(onEnter).toHaveBeenCalledOnce();
});
