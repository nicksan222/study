import { noteIdSchema } from '@study/server/api';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { authoredPage } from '../document-editing/test-support';
import type * as NotePageCardModule from './note-page-card';

let NotePageCard: typeof NotePageCardModule.NotePageCard;

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => ({ t: (key: string) => key, locale: 'english' })
    }))
  );
  ({ NotePageCard } = await import('./note-page-card'));
});

test.afterEach(() => cleanup());

/** The card's menu links to the study-notes reader, so it needs a router like the app. */
function routed(Wrapper: ComponentType<{ children: ReactNode }>) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] })
  });

  return ({ children }: { children: ReactNode }) => (
    <Wrapper>
      <RouterContextProvider router={router}>{children}</RouterContextProvider>
    </Wrapper>
  );
}

test('opens the exact authored page from its context menu', async ({ expect }) => {
  const document = authoredPage();
  const open = vi.fn();

  render(<NotePageCard page={document} active={false} onOpen={open} />, {
    wrapper: routed(rpcHandlersTransport({}).wrapper)
  });
  expect(screen.queryByRole('button', { name: 'NoteDeleteItem' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'NoteDeleteVersion' })).not.toBeInTheDocument();
  fireEvent.contextMenu(screen.getByRole('button', { name: /New page/ }), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  expect(open).not.toHaveBeenCalled();
  expect(await screen.findByRole('menuitem', { name: 'NoteDeleteItem' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: 'NoteDeleteVersion' })).toBeVisible();
  await userEvent.setup().click(await screen.findByRole('menuitem', { name: 'NoteOpenPage' }));
  expect(open).toHaveBeenCalledExactlyOnceWith(document);
});

test('archives the exact authored page membership in this note', async ({ expect }) => {
  const noteId = noteIdSchema.parse(15n);
  const archive = vi.fn().mockResolvedValue(undefined);

  const document = authoredPage();

  render(<NotePageCard noteId={noteId} page={document} active={false} onOpen={vi.fn()} />, {
    wrapper: routed(rpcHandlersTransport({ 'notes.setItemArchived': archive }).wrapper)
  });
  const name = /New page/;

  await screen.findByRole('button', { name });
  await vi.waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
  const target = screen.getByRole('button', { name });

  fireEvent.contextMenu(target, { button: 2, clientX: 80, clientY: 80 });
  await userEvent.setup().click(await screen.findByRole('menuitem', { name: 'NoteArchive' }));
  await vi.waitFor(() =>
    expect(archive).toHaveBeenCalledExactlyOnceWith({
      noteId,
      target: { kind: 'page', id: document.id },
      archived: true
    })
  );
});

test('copies the page title and links to its study notes from the card menu', async ({
  expect
}) => {
  const document = authoredPage();
  const writeText = vi.fn().mockResolvedValue(undefined);

  vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText } as unknown as Clipboard);
  render(<NotePageCard page={document} active={false} onOpen={vi.fn()} />, {
    wrapper: routed(rpcHandlersTransport({}).wrapper)
  });
  fireEvent.contextMenu(screen.getByRole('button', { name: /New page/ }), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  expect(
    await screen.findByRole('menuitem', { name: 'ContextNoteOpenInStudyNotes' })
  ).toHaveAttribute('href', `/practice/study-notes/${document.id}`);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'CopyTitle' }));
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(document.title));
});
