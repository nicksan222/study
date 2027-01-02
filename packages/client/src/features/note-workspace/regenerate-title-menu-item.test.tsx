import { catalogs, createLocalization } from '@study/localization';
import { noteIdSchema } from '@study/server/api';
import type { Execution } from '@study/server/api';
import { ContextMenu, ContextMenuPopup, ContextMenuTrigger } from '@study/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import type * as AiReadinessModule from '#client/lib/ai-readiness.ts';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as NoteTitleQueries from './note-title.queries';
import type * as RegenerateTitle from './regenerate-title-menu-item';

const copy = catalogs.english;

const noteId = noteIdSchema.parse(1n);

const execution: Execution = {
  id: 'title-run' as Execution['id'],
  workflow: 'notes.title',
  correlationId: 'title-request',
  status: 'running',
  outcome: null,
  failureKind: null,
  configurationWaitReason: null,
  canCancel: true,
  createdAtMs: 1n,
  updatedAtMs: 1n
};

let RegenerateTitleMenuItem: typeof RegenerateTitle.RegenerateTitleMenuItem;

let useRegenerateNoteTitle: typeof NoteTitleQueries.useRegenerateNoteTitle;

let useAiReadiness: typeof AiReadinessModule.useAiReadiness;

let openAiSettings: ReturnType<typeof vi.fn<() => void>>;

let addToast: ReturnType<typeof vi.fn>;

test.beforeEach(async ({ moduleMocks }) => {
  openAiSettings = vi.fn();
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => createLocalization('english') }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: vi.fn(() => 'ready') }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/ai-settings-dialog.ts', async (original) => ({
      ...(await original<object>()),
      openAiSettings
    }))
  );
  ({ useAiReadiness } = await import('#client/lib/ai-readiness.ts'));
  ({ useRegenerateNoteTitle } = await import('./note-title.queries'));
  ({ RegenerateTitleMenuItem } = await import('./regenerate-title-menu-item'));
  const { toastManager } = await import('@study/ui');

  addToast = vi.spyOn(toastManager, 'add').mockReturnValue('toast') as typeof addToast;
});

function Menu() {
  const title = useRegenerateNoteTitle(noteId);

  return (
    <ContextMenu>
      <ContextMenuTrigger>Note</ContextMenuTrigger>
      <ContextMenuPopup>
        <RegenerateTitleMenuItem title={title} />
      </ContextMenuPopup>
    </ContextMenu>
  );
}

function mount(item: Partial<Execution> = {}) {
  const requestTitle = vi.fn(async () => ({ requestId: 'title-request', noteId }));
  const fixture = rpcHandlersTransport({
    'notes.requestTitle': requestTitle,
    'workflows.executions': async () => ({ items: [{ ...execution, ...item }], next: null })
  });

  render(<Menu />, { wrapper: fixture.wrapper });

  return { requestTitle };
}

async function openMenu() {
  fireEvent.contextMenu(screen.getByText('Note'));

  return screen.findByRole('menuitem');
}

test('says that a paused title waits for Settings and leads there', async ({ expect }) => {
  const { requestTitle } = mount({
    status: 'suspended',
    configurationWaitReason: 'model_unavailable'
  });

  fireEvent.click(await openMenu());
  await waitFor(() => expect(requestTitle).toHaveBeenCalledOnce());
  await waitFor(async () => expect(await openMenu()).toHaveAttribute('title', copy.NoteWaitModel));
  const item = screen.getByRole('menuitem', { name: copy.RegenerateTitlePaused });

  expect(item).not.toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(item);
  expect(openAiSettings).toHaveBeenCalledOnce();
  expect(requestTitle).toHaveBeenCalledOnce();
});

test('leads to Settings instead of sending a title request without a provider', async ({
  expect
}) => {
  vi.mocked(useAiReadiness).mockReturnValue('setup');
  const { requestTitle } = mount();
  const item = await openMenu();

  expect(item).toHaveAttribute('title', copy.AiReadinessSetup);
  fireEvent.click(item);
  expect(openAiSettings).toHaveBeenCalledOnce();
  expect(requestTitle).not.toHaveBeenCalled();
});

test('reports the provider failure with a way to Settings', async ({ expect }) => {
  mount({ status: 'completed', outcome: 'failure', failureKind: 'rate_limited' });

  fireEvent.click(await openMenu());
  await waitFor(() =>
    expect(addToast).toHaveBeenCalledExactlyOnceWith({
      title: copy.TitleGenerationFailed,
      description: copy.AiFailureRateLimited,
      type: 'error',
      actionProps: {
        children: copy.AiReadinessOpenSettings,
        'aria-haspopup': 'dialog',
        onClick: openAiSettings
      }
    })
  );
});
