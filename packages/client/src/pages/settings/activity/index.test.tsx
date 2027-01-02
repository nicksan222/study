import { catalogs } from '@study/localization';
import { executionIdSchema, StudyError } from '@study/server/api';
import type { Execution } from '@study/server/api';
import { within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';

import { AiActivitySettings } from './index';

function execution(id: string, workflow: string, state: Partial<Execution> = {}): Execution {
  return {
    id: executionIdSchema.parse(id),
    workflow,
    status: 'completed',
    outcome: 'success',
    failureKind: null,
    correlationId: null,
    configurationWaitReason: null,
    canCancel: false,
    createdAtMs: 1_800_000_000_000n,
    updatedAtMs: 1_800_000_001_000n,
    ...state
  };
}

test('opens terminal run details and retains the selected run across live history changes', async ({
  rpc,
  react,
  expect
}) => {
  const { user, screen } = react;
  const saved = execution('private-run-id', 'materials.generation');
  const items = [
    saved,
    // The server reports every cancelled execution as a failure of kind `cancelled`.
    execution('cancelled-id', 'notes.reply', {
      status: 'cancelled',
      outcome: 'failure',
      failureKind: 'cancelled'
    }),
    execution('failed-id', 'learning.quiz-grading', {
      outcome: 'failure',
      failureKind: 'not_enough'
    })
  ];
  const selected = vi.fn(() => []);

  rpc.given({ 'workflows.executions': { items, next: null } });
  rpc.handle({ 'workflows.agentProgress': selected });
  react.render(<AiActivitySettings />);
  const savedRow = await screen.findByRole('button', { name: 'Create study material' });

  expect(within(savedRow).getByText(/Completed/)).toBeVisible();
  expect(savedRow).toHaveAccessibleDescription(/^Completed 1 second · /);
  expect(
    within(screen.getByRole('button', { name: 'Generate reply' })).getByText(/Cancelled/)
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Generate reply' })).toHaveAccessibleDescription(
    /^Cancelled Stopped after 1 second · /
  );
  expect(
    within(screen.getByRole('button', { name: 'Review answer' })).getByText(/Failed/)
  ).toBeVisible();
  expect(screen.queryByText(saved.id)).not.toBeInTheDocument();
  await user.click(savedRow);
  expect(
    await screen.findByRole('dialog', { name: catalogs.english.AgentActivityDetails })
  ).toBeVisible();
  expect(selected).toHaveBeenCalledWith({ executionId: saved.id });
  await rpc.update({ 'workflows.executions': { items: [], next: null } });
  expect(screen.getByRole('dialog', { name: catalogs.english.AgentActivityDetails })).toBeVisible();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByText(catalogs.english.AiActivityEmpty)).toBeVisible();
});

test('paginates older runs with fixed bounded reads and restores the newest page', async ({
  rpc,
  react,
  expect
}) => {
  const { user, screen } = react;
  const newest = execution('newest', 'materials.generation');
  const older = execution('older', 'sources.ingestion');
  const cursor = { id: newest.id, createdAtMs: newest.createdAtMs };
  const inputs: unknown[] = [];

  rpc.handle({
    'workflows.executions': (input) => {
      inputs.push(input);

      return input.before ? { items: [older], next: null } : { items: [newest], next: cursor };
    }
  });

  react.render(<AiActivitySettings />);
  await user.click(await screen.findByRole('button', { name: catalogs.english.AiActivityOlder }));
  expect(await screen.findByRole('button', { name: 'Import material' })).toBeVisible();
  expect(inputs).toContainEqual({ limit: 30, before: cursor });
  await user.click(screen.getByRole('button', { name: catalogs.english.AiActivityRecent }));
  expect(await screen.findByRole('button', { name: 'Create study material' })).toBeVisible();
  expect(
    screen.queryByRole('button', { name: catalogs.english.AiActivityRecent })
  ).not.toBeInTheDocument();
});

test('explains why a parked run waits and leads to the AI models section', async ({
  rpc,
  react,
  expect
}) => {
  const copy = catalogs.english;
  const { user, screen } = react;
  const openModels = vi.fn();

  rpc.given({
    'workflows.executions': {
      items: [
        execution('parked-id', 'materials.generation', {
          status: 'suspended',
          outcome: null,
          configurationWaitReason: 'model_unavailable'
        })
      ],
      next: null
    }
  });
  rpc.handle({ 'workflows.agentProgress': () => [] });
  react.render(<AiActivitySettings onOpenModels={openModels} />);

  const row = await screen.findByRole('button', { name: 'Create study material' });

  expect(row).toHaveAccessibleDescription(expect.stringContaining(copy.NoteWaitModel));
  await user.click(row);

  const details = within(await screen.findByRole('dialog', { name: copy.AgentActivityDetails }));

  expect(details.getByText(copy.NoteWaitModel)).toBeVisible();
  await user.click(details.getByRole('button', { name: copy.AiSettingsTitle }));
  expect(openModels).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test.extend('locale', 'italian')(
  'shows localized loading, recovers a failed read and explains an empty history',
  async ({ rpc, react, expect }) => {
    const { user, screen } = react;
    const ready = Promise.withResolvers<void>();
    let failed = true;

    rpc.handle({
      'workflows.executions': async () => {
        await ready.promise;

        if (failed) throw new StudyError('transient', 'offline');

        return { items: [], next: null };
      }
    });

    react.render(<AiActivitySettings />);
    expect(screen.getByText(catalogs.italian.AiActivityLoading)).toBeVisible();
    ready.resolve();
    expect(await screen.findByText(catalogs.italian.AiActivityError)).toBeVisible();
    failed = false;
    await user.click(screen.getByRole('button', { name: catalogs.italian.Retry }));
    expect(await screen.findByText(catalogs.italian.AiActivityEmpty)).toBeVisible();
  }
);
