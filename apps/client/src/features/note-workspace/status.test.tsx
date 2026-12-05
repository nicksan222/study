import { catalogs, createLocalization } from '@study/localization';
import { render, screen, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as __MockType0 from './status';

let ExecutionStatus: typeof __MockType0.ExecutionStatus;

let api: ReturnType<typeof createMockState>['api'];

function mount({
  rpcTestTransport,
  render
}: Pick<ClientTestContext, 'rpcTestTransport' | 'render'>) {
  const fixture = rpcTestTransport(async () => {
    const page = await api.executions();

    return {
      ...page,
      items: page.items.map((item: object) => ({
        correlationId: 'prompt',
        failureKind: null,
        configurationWaitReason: null,
        canCancel: false,
        ...item
      }))
    };
  });

  return render(<ExecutionStatus requestId="prompt" />, { wrapper: fixture.wrapper });
}

function createMockState() {
  return {
    api: (() => ({ executions: vi.fn() }))()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  const __mockState = createMockState();

  api = __mockState.api;

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => createLocalization('english')
    }))
  );
  moduleMocks.use(
    vi.doMock('@tanstack/react-router', () => ({
      Link: ({ children, to, ...props }: React.ComponentProps<'a'> & { to: string }) => (
        <a href={to} {...props}>
          {children}
        </a>
      )
    }))
  );
  const __mockModule0 = await import('./status');

  ExecutionStatus = __mockModule0.ExecutionStatus;
});

test('shows real request work in chronological muted rows', async ({ expect }) => {
  api.executions.mockResolvedValue({
    items: [
      {
        id: 'reply',
        workflow: 'notes.reply',
        createdAtMs: 1000n,
        updatedAtMs: 2000n,
        status: 'running',
        outcome: null
      },
      {
        id: 'import',
        workflow: 'sources.ingestion',
        createdAtMs: 1000n,
        updatedAtMs: 2000n,
        status: 'completed',
        outcome: 'success'
      }
    ],
    next: null
  });
  mount({ rpcTestTransport, render });
  await screen.findByText('Generate reply');
  const work = screen.getByRole('status', { name: 'Work for this prompt' });

  expect(work.textContent).toMatch(/Import material.*Completed.*Generate reply.*Working/s);
  expect(within(work).queryByRole('button')).not.toBeInTheDocument();
});

test('keeps actionable authentication errors below the work row', async ({ expect }) => {
  api.executions.mockResolvedValue({
    items: [
      {
        id: 'reply',
        workflow: 'notes.reply',
        createdAtMs: 1000n,
        updatedAtMs: 2000n,
        status: 'completed',
        outcome: 'failure',
        failureKind: 'auth'
      }
    ],
    next: null
  });
  mount({ rpcTestTransport, render });
  expect(await screen.findByText(catalogs.english.NoteAuthError)).toBeInTheDocument();
  expect(screen.getByText('Generate reply')).toBeInTheDocument();
});

test('explains a configuration wait and offers settings', async ({ expect }) => {
  api.executions.mockResolvedValue({
    items: [
      {
        id: 'wait',
        workflow: 'pages.transform',
        createdAtMs: 1000n,
        updatedAtMs: 2000n,
        status: 'suspended',
        outcome: null,
        configurationWaitReason: 'auth'
      }
    ],
    next: null
  });
  mount({ rpcTestTransport, render });
  await screen.findByText('Rewrite page');
  screen.getByText('Rewrite page').click();
  expect(await screen.findByText(catalogs.english.NoteWaitAuth)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: catalogs.english.Settings })).toHaveAttribute(
    'href',
    '/settings'
  );
});

test('labels an unsupported workflow as a failure', async ({ expect }) => {
  api.executions.mockResolvedValue({
    items: [
      {
        id: 'unsupported',
        workflow: 'notes.reply',
        createdAtMs: 1000n,
        updatedAtMs: 2000n,
        status: 'completed',
        outcome: 'failure',
        failureKind: 'unsupported'
      }
    ],
    next: null
  });
  mount({ rpcTestTransport, render });
  expect(await screen.findByText(catalogs.english['workspace.state.failure'])).toBeInTheDocument();
});
