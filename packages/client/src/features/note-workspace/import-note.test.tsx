import { StudyError, noteSchema } from '@study/server/api';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as ImportModule from './import-note';

let ImportNoteDialog: typeof ImportModule.ImportNoteDialog;

let api: ReturnType<typeof createApi>;

function createApi() {
  return { importNote: vi.fn(), navigate: vi.fn() };
}

const note = noteSchema.parse({
  id: 7n,
  title: 'Mitosis',
  titleSource: 'user',
  projectIds: [],
  archivedAt: null,
  createdAt: 1n,
  updatedAt: 1n
});

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  moduleMocks.use(vi.doMock('@tanstack/react-router', () => ({ useNavigate: () => api.navigate })));
  ({ ImportNoteDialog } = await import('./import-note'));
});

test.afterEach(() => cleanup());

function renderDialog(onOpenChange = vi.fn()) {
  const { wrapper: Provider } = rpcTestTransport(async (_tag, input) => api.importNote(input));

  render(
    <Provider>
      <ImportNoteDialog open onOpenChange={onOpenChange} />
    </Provider>
  );

  return onOpenChange;
}

function chooseFile(file: File) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;

  fireEvent.change(input, { target: { files: [file] } });
}

test('a picked file is uploaded at once and the imported note opens', async ({ expect }) => {
  api.importNote.mockResolvedValue(note);
  const onOpenChange = renderDialog();

  chooseFile(new File(['# Mitosis\n\nPhases.'], 'mitosis.md', { type: 'text/markdown' }));

  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  const input = api.importNote.mock.calls[0]![0];

  expect(input).toMatchObject({ kind: 'file', name: 'mitosis.md' });
  expect(new TextDecoder().decode(input.bytes)).toBe('# Mitosis\n\nPhases.');
  expect(api.navigate).toHaveBeenCalledWith({
    to: '/notes/$noteId',
    params: { noteId: note.id },
    search: {}
  });
});

test('a link is checked before it is sent, then imported', async ({ expect }) => {
  api.importNote.mockResolvedValue(note);
  renderDialog();

  fireEvent.click(screen.getByRole('button', { name: 'ImportNoteFromLink' }));
  const link = screen.getByLabelText('ImportNoteLink');

  fireEvent.change(link, { target: { value: 'ftp://example.com/notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'ImportNoteSubmit' }));
  await screen.findByText('ImportNoteInvalidLink');
  expect(api.importNote).not.toHaveBeenCalled();

  fireEvent.change(link, { target: { value: ' https://example.com/cells ' } });
  expect(screen.queryByText('ImportNoteInvalidLink')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'ImportNoteSubmit' }));

  await waitFor(() => expect(api.navigate).toHaveBeenCalledOnce());
  expect(api.importNote.mock.calls[0]![0]).toMatchObject({
    kind: 'url',
    url: 'https://example.com/cells'
  });
});

for (const [name, error, source, message] of [
  [
    'an unsupported file',
    new StudyError('unsupported', 'No importer', { reason: 'note_import.unsupported_format' }),
    'file',
    'ImportNoteUnsupported'
  ],
  [
    'an empty file',
    new StudyError('invalid_input', 'Empty', { reason: 'note_import.empty' }),
    'file',
    'ImportNoteEmpty'
  ],
  [
    'an unreachable page',
    new StudyError('invalid_input', 'Page returned 404'),
    'url',
    'ImportNoteUnreachable'
  ],
  ['an unexpected failure', new StudyError('internal', 'Broken'), 'file', 'ImportNoteFailed']
] as const) {
  test(`${name} keeps the dialog open and says why`, async ({ expect }) => {
    api.importNote.mockRejectedValue(error);
    const onOpenChange = renderDialog();

    if (source === 'file') chooseFile(new File(['x'], 'notes.txt'));
    else {
      fireEvent.click(screen.getByRole('button', { name: 'ImportNoteFromLink' }));
      fireEvent.change(screen.getByLabelText('ImportNoteLink'), {
        target: { value: 'https://example.com/missing' }
      });
      fireEvent.click(screen.getByRole('button', { name: 'ImportNoteSubmit' }));
    }

    await screen.findByText(message);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(api.navigate).not.toHaveBeenCalled();
  });
}

test('a file over the limit is refused without uploading it', async ({ expect }) => {
  renderDialog();

  chooseFile(new File([new Uint8Array(16 * 1024 * 1024 + 1)], 'huge.txt'));

  await screen.findByText('ImportNoteTooLarge');
  expect(api.importNote).not.toHaveBeenCalled();
});
