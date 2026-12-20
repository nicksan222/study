import { catalogs } from '@study/localization';
import {
  StudyError,
  projectIdSchema,
  materialGenerationSnapshotSchema,
  executionIdSchema
} from '@study/server/api';
import type { Execution } from '@study/server/api';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider
} from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { vi } from 'vite-plus/test';

import type * as Testing from '#client/lib/api/testing.tsx';
import type { StudyClient } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as Subject from './sidebar-generations';

const en = catalogs.english;

let PracticeSidebarGenerations: typeof Subject.PracticeSidebarGenerations;

let rpcHandlersTransport: typeof Testing.rpcHandlersTransport;

// Retry acknowledgements live in module state, so each case loads fresh modules.
test.beforeEach(async ({ moduleMocks: _scope }) => {
  ({ PracticeSidebarGenerations } = await import('./sidebar-generations'));
  ({ rpcHandlersTransport } = await import('#client/lib/api/testing.tsx'));
});

const project = projectIdSchema.parse(1n);

const generation = materialGenerationSnapshotSchema.parse({
  id: 'quiz-request',
  projectId: project,
  title: 'Cell division quiz',
  kind: 'quiz',
  inputs: [{ kind: 'page', versionId: 8n }],
  cancelled: false,
  errorKind: null,
  resultVersionId: null
});

function mount(
  { vi, render }: Pick<ClientTestContext, 'vi' | 'render'>,
  fail = false,
  failed = false
) {
  const current = failed ? { ...generation, errorKind: 'invalid_input' as const } : generation;
  let executions: Execution[] = [];
  let active = true;
  const stop = vi.fn<StudyClient['materials.cancelMaterialGeneration']>().mockImplementation(() => {
    if (fail) return Promise.reject(new StudyError('transient', 'Offline'));

    active = false;

    return Promise.resolve({ ...generation, cancelled: true });
  });
  const list = vi
    .fn<StudyClient['materials.activeMaterialGenerations']>()
    .mockImplementation(() => Promise.resolve(active ? [current] : []));
  const retry = vi
    .fn<StudyClient['materials.retryMaterialGeneration']>()
    .mockImplementation(() => Promise.resolve(current));
  const runs = vi
    .fn<StudyClient['workflows.executions']>()
    .mockImplementation(() => Promise.resolve({ items: executions, next: null }));
  const rpc = {
    'materials.retryMaterialGeneration': retry,
    'workflows.executions': runs,
    'workflows.agentProgress': () => Promise.resolve([]),
    'materials.activeMaterialGenerations': list,
    'materials.cancelMaterialGeneration': stop
  };

  const fixture = rpcHandlersTransport(rpc);
  // Cards link to their generation page, so they render inside a router.
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/practice'] })
  });

  const mounted = render(
    <PracticeSidebarGenerations project={project} subjects={[]} query="" enabled />,
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <fixture.wrapper>
          <RouterContextProvider router={router}>{children}</RouterContextProvider>
        </fixture.wrapper>
      )
    }
  );

  return {
    mounted,
    stop,
    list,
    retry,
    runs,
    notify: fixture.notify,
    setExecutions: (items: typeof executions) => {
      executions = items;
    }
  };
}

test('recovers a running request and stops it from its sidebar card', async ({ expect }) => {
  const user = userEvent.setup();
  const { stop, list } = mount({ vi, render });

  expect(await screen.findByRole('link', { name: generation.title })).toHaveAttribute(
    'href',
    expect.stringContaining('/practice/generations/quiz-request')
  );
  expect(list).toHaveBeenCalledWith({ projectId: project });
  await user.click(screen.getByRole('button', { name: 'Stop generating Cell division quiz' }));
  await waitFor(() => expect(stop).toHaveBeenCalledWith({ requestId: generation.id }));
  await waitFor(() => expect(screen.queryByText(generation.title)).not.toBeInTheDocument());
});

test('keeps a failed stop visible and offers the stop again in its context menu', async ({
  expect
}) => {
  const user = userEvent.setup();

  mount({ vi, render }, true);
  await user.click(
    await screen.findByRole('button', { name: 'Stop generating Cell division quiz' })
  );
  expect(
    await screen.findByRole('status', { name: en.PracticeGenerationStopStatus })
  ).toBeVisible();
  expect(screen.getByText(generation.title)).toBeVisible();
  await user.pointer({ target: screen.getByText(generation.title), keys: '[MouseRight]' });
  expect(
    await screen.findByRole('menuitem', { name: en.PracticeGenerationStopAction })
  ).toBeEnabled();
});

test('replaces a failed dismissal with the current retry status', async ({ expect }) => {
  const user = userEvent.setup();

  mount({ vi, render }, true, true);

  await user.click(await screen.findByRole('button', { name: 'Dismiss Cell division quiz' }));
  await screen.findByRole('status', { name: en.PracticeGenerationStopStatus });
  await user.click(screen.getByRole('button', { name: en.Retry }));

  expect(await screen.findByRole('status', { name: en.PracticeGenerationRetrying })).toBeVisible();
  expect(
    screen.queryByRole('status', { name: en.PracticeGenerationStopStatus })
  ).not.toBeInTheDocument();
});

test('retains failed work with recovery actions and keeps history out of the sidebar', async ({
  expect
}) => {
  const user = userEvent.setup();
  const { stop } = mount({ vi, render }, false, true);

  expect(await screen.findByText(generation.title)).toBeVisible();
  expect(
    await screen.findByRole('status', { name: en.PracticeGenerationFailedStatus })
  ).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  expect(screen.getByRole('button', { name: en.Retry })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Dismiss Cell division quiz' })).toBeEnabled();
  expect(
    screen.queryByRole('button', { name: 'Stop generating Cell division quiz' })
  ).not.toBeInTheDocument();
  expect(screen.queryByLabelText(en.AgentActivitySteps)).not.toBeInTheDocument();
  expect(
    screen.queryByRole('status', { name: en.PracticeGenerationRunning })
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Dismiss Cell division quiz' }));
  await waitFor(() => expect(stop).toHaveBeenCalledWith({ requestId: generation.id }));
  await waitFor(() => expect(screen.queryByText(generation.title)).not.toBeInTheDocument());
});

test('reuses an uncertain retry identity and waits for that exact admitted attempt', async ({
  expect
}) => {
  const user = userEvent.setup();
  const fixture = mount({ vi, render }, false, true);

  fixture.retry.mockImplementationOnce(() =>
    Promise.reject(new StudyError('transient', 'Lost receipt'))
  );
  await user.click(await screen.findByRole('button', { name: en.Retry }));
  expect(
    await screen.findByRole('status', { name: en.PracticeGenerationRetryStatus })
  ).toBeVisible();
  const first = fixture.retry.mock.calls[0]![0];

  await waitFor(() =>
    expect(fixture.runs).toHaveBeenCalledWith({
      correlationId: generation.id,
      eventId: first.retryId,
      limit: 30
    })
  );
  await user.click(screen.getByRole('button', { name: en.Retry }));
  await waitFor(() => expect(fixture.retry).toHaveBeenCalledTimes(2));
  expect(fixture.retry.mock.calls[1]![0]).toEqual(first);
  expect(screen.queryByRole('button', { name: en.Retry })).not.toBeInTheDocument();
  fixture.setExecutions([
    {
      id: executionIdSchema.parse('retry-run'),
      workflow: 'materials.generation',
      correlationId: generation.id,
      status: 'completed',
      outcome: 'failure',
      failureKind: 'invalid_input',
      configurationWaitReason: null,
      canCancel: false,
      createdAtMs: 1n,
      updatedAtMs: 2n
    }
  ]);
  await fixture.notify();
  await waitFor(() => expect(screen.getByRole('button', { name: en.Retry })).toBeEnabled());
  await user.click(screen.getByRole('button', { name: en.Retry }));
  await waitFor(() => expect(fixture.retry).toHaveBeenCalledTimes(3));
  expect(fixture.retry.mock.calls[2]![0].retryId).not.toBe(first.retryId);
});

test('recovers a lost retry receipt after remount without creating another attempt', async ({
  expect
}) => {
  const user = userEvent.setup();
  const fixture = mount({ vi, render }, false, true);

  fixture.retry.mockImplementationOnce(() =>
    Promise.reject(new StudyError('transient', 'Lost receipt'))
  );
  await user.click(await screen.findByRole('button', { name: en.Retry }));
  await screen.findByRole('status', { name: en.PracticeGenerationRetryStatus });
  const first = fixture.retry.mock.calls[0]![0];

  fixture.mounted.rerender(<></>);
  fixture.setExecutions([
    {
      id: executionIdSchema.parse('admitted-retry'),
      workflow: 'materials.generation',
      correlationId: generation.id,
      status: 'running',
      outcome: null,
      failureKind: null,
      configurationWaitReason: null,
      canCancel: true,
      createdAtMs: 1n,
      updatedAtMs: 2n
    }
  ]);
  fixture.mounted.rerender(
    <PracticeSidebarGenerations project={project} subjects={[]} query="" enabled />
  );
  await fixture.notify();
  await screen.findByRole('status', { name: en.PracticeGenerationRetrying });
  expect(screen.queryByRole('button', { name: en.Retry })).not.toBeInTheDocument();
  expect(fixture.runs).toHaveBeenCalledWith({
    correlationId: generation.id,
    eventId: first.retryId,
    limit: 30
  });
  expect(fixture.retry).toHaveBeenCalledTimes(1);
});

test('preserves a newer uncertain retry when an older receipt arrives after remount', async ({
  expect
}) => {
  const user = userEvent.setup();
  const fixture = mount({ vi, render }, false, true);
  const receipt = Promise.withResolvers<typeof generation>();

  fixture.retry.mockImplementationOnce(() => receipt.promise);
  await user.click(await screen.findByRole('button', { name: en.Retry }));
  await waitFor(() => expect(fixture.retry).toHaveBeenCalledTimes(1));
  const first = fixture.retry.mock.calls[0]![0];

  fixture.runs.mockImplementation(({ eventId }) =>
    Promise.resolve({
      items:
        eventId === first.retryId
          ? [
              {
                id: executionIdSchema.parse('older-failed-retry'),
                workflow: 'materials.generation',
                correlationId: generation.id,
                status: 'completed',
                outcome: 'failure',
                failureKind: 'invalid_input',
                configurationWaitReason: null,
                canCancel: false,
                createdAtMs: 1n,
                updatedAtMs: 2n
              }
            ]
          : [],
      next: null
    })
  );
  fixture.mounted.rerender(<></>);
  fixture.mounted.rerender(
    <PracticeSidebarGenerations project={project} subjects={[]} query="" enabled />
  );
  await fixture.notify();
  fixture.retry.mockImplementationOnce(() =>
    Promise.reject(new StudyError('transient', 'Lost newer receipt'))
  );
  await user.click(await screen.findByRole('button', { name: en.Retry }));
  await screen.findByRole('status', { name: en.PracticeGenerationRetryStatus });
  const second = fixture.retry.mock.calls[1]![0];

  expect(second.retryId).not.toBe(first.retryId);
  await act(async () => {
    receipt.resolve(generation);
    await receipt.promise;
  });
  await user.click(await screen.findByRole('button', { name: en.Retry }));
  await waitFor(() => expect(fixture.retry).toHaveBeenCalledTimes(3));
  expect(fixture.retry.mock.calls[2]![0]).toEqual(second);
});

test('opens work details on demand from the current status context menu', async ({ expect }) => {
  const user = userEvent.setup();

  mount({ vi, render });
  const status = await screen.findByRole('status', { name: en.PracticeGenerationRunning });

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.pointer({ target: status, keys: '[MouseRight]' });
  await user.click(await screen.findByRole('menuitem', { name: en.AgentActivityDetails }));
  const dialog = await screen.findByRole('dialog', { name: en.AgentActivityDetails });

  expect(within(dialog).getByText(en.AgentActivityWaiting)).toBeVisible();
  await user.click(within(dialog).getByRole('button', { name: en.Close }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('status', { name: en.PracticeGenerationRunning })).toBeVisible();
});

test('a failed card menu opens its progress, copies its link and retries the generation', async ({
  expect
}) => {
  const user = userEvent.setup();
  const { retry } = mount({ vi, render }, false, true);

  // The menu opens the same page as the card's own link.
  const href = (await screen.findByRole('link', { name: generation.title })).getAttribute('href');

  expect(href).toMatch(/^\/practice\/generations\/quiz-request\?/);
  await user.pointer({ target: screen.getByText(generation.title), keys: '[MouseRight]' });
  expect(await screen.findByRole('menuitem', { name: en.PracticeOpenGeneration })).toHaveAttribute(
    'href',
    href
  );
  expect(screen.getByRole('menuitem', { name: en.PracticeGenerationDismiss })).toBeEnabled();
  await user.click(screen.getByRole('menuitem', { name: en.Copy }));
  fireEvent.click(await screen.findByRole('menuitem', { name: en.CopyLink }));
  expect(await navigator.clipboard.readText()).toBe(new URL(href!, location.origin).href);

  fireEvent.contextMenu(screen.getByText(generation.title));
  fireEvent.click(await screen.findByRole('menuitem', { name: en.PracticeGenerationRetryAction }));
  await waitFor(() => expect(retry).toHaveBeenCalledOnce());
});
