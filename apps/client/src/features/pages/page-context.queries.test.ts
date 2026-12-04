import { noteIdSchema, pageIdSchema, pageVersionIdSchema } from '@study/contracts';
import { test } from '@study/testing';

import { configureRpcTransport } from '#client/lib/api/index.ts';

import { attachPageToNote } from './page-context.queries';

const createApi = ({ vi }: Pick<test.unit.Context, 'vi'>) => ({
  attach: vi.fn(),
  selection: vi.fn(),
  update: vi.fn()
});

let api: ReturnType<typeof createApi>;

const input = {
  pageId: pageIdSchema.parse(4n),
  versionId: pageVersionIdSchema.parse(8n),
  noteId: noteIdSchema.parse(2n)
};

const target = {
  input: { kind: 'page', versionId: input.versionId },
  scope: { kind: 'document' }
};

test.unit.beforeEach(({ vi, rpcHandlersTransport }) => {
  api = createApi({ vi });
  api.attach.mockResolvedValue(undefined);
  api.update.mockResolvedValue({ revision: 13n, targets: [] });
  const harness = rpcHandlersTransport({
    'pages.attach': api.attach,
    'notes.noteSelection': api.selection,
    'notes.updateNoteSelection': api.update
  });

  configureRpcTransport(harness.transport);
});

test.unit.stable(
  'adds the exact document version using the current selection revision while preserving other context',
  async ({ expect }) => {
    const existing = {
      input: { kind: 'page', versionId: pageVersionIdSchema.parse(7n) },
      scope: { kind: 'document' }
    };

    api.selection.mockResolvedValue({ revision: 12n, targets: [existing] });
    await attachPageToNote(input);
    expect(api.attach).toHaveBeenCalledExactlyOnceWith({
      pageId: input.pageId,
      noteId: input.noteId
    });
    expect(api.update).toHaveBeenCalledExactlyOnceWith({
      noteId: input.noteId,
      expectedRevision: 12n,
      targets: [existing, target]
    });
  }
);

test.unit.stable(
  'does not duplicate already selected document context when retried',
  async ({ expect }) => {
    api.selection.mockResolvedValue({ revision: 13n, targets: [target] });
    await attachPageToNote(input);
    expect(api.update).not.toHaveBeenCalled();
  }
);

test.unit.stable('does not continue after attachment fails', async ({ expect }) => {
  api.attach.mockRejectedValue(new Error('Unavailable'));
  await expect(attachPageToNote(input)).rejects.toMatchObject({ message: 'Unavailable' });
  expect(api.selection).not.toHaveBeenCalled();
  expect(api.update).not.toHaveBeenCalled();
});
