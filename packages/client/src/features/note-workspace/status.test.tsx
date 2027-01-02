import { catalogs, createLocalization } from '@study/localization';
import { StudyError } from '@study/server/api';
import { render, screen, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as StatusModule from './status';

let ExecutionStatus: typeof StatusModule.ExecutionStatus;

let NoteError: typeof StatusModule.NoteError;

let api: ReturnType<typeof createApi>;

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

function createApi() {
  return { executions: vi.fn() };
}

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => createLocalization('english')
    }))
  );
  ({ ExecutionStatus, NoteError } = await import('./status'));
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
  expect(await screen.findByText(catalogs.english.AiFailureAuth)).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: catalogs.english.AiReadinessOpenSettings })
  ).toBeInTheDocument();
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
  expect(
    screen.getByRole('button', { name: new RegExp(catalogs.english.AiReadinessOpenSettings) })
  ).toHaveAttribute('aria-haspopup', 'dialog');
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
  expect(screen.getByText(catalogs.english.NoteWorkFailed)).toBeInTheDocument();
  expect(screen.queryByText(catalogs.english.NoteRequestError)).toBeNull();
});

test.for([
  { kind: 'auth', copy: 'AiFailureAuth', settings: true },
  { kind: 'config', copy: 'AiFailureConfig', settings: true },
  { kind: 'model_unavailable', copy: 'AiFailureModelUnavailable', settings: true },
  { kind: 'rate_limited', copy: 'AiFailureRateLimited', settings: true },
  { kind: 'invalid_input', copy: 'NoteConflict', settings: false },
  { kind: 'transient', copy: 'NoteRequestError', settings: false }
] as const)(
  'says why a request ended with $kind and offers what can help',
  ({ kind, copy, settings }, { expect }) => {
    render(<NoteError error={new StudyError(kind, '')} retry={() => {}} />);

    expect(screen.getByText(catalogs.english[copy])).toBeInTheDocument();
    expect(screen.getByRole('button', { name: catalogs.english.Retry })).toBeEnabled();
    expect(
      screen.queryAllByRole('button', { name: catalogs.english.AiReadinessOpenSettings })
    ).toHaveLength(settings ? 1 : 0);
  }
);
