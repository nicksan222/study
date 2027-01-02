import { catalogs } from '@study/localization';
import { agentRunIdSchema, executionIdSchema } from '@study/server/api';
import type { AgentProgress } from '@study/server/api';
import { waitFor, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

import { RunHistory } from './run-history';

type Run = AgentProgress;

const en = catalogs.english;

const base: Run = {
  runId: agentRunIdSchema.parse('root'),
  executionId: executionIdSchema.parse('execution'),
  executionStatus: 'completed',
  agentId: 'internal-id',
  mode: 'object',
  text: '',
  status: 'completed',
  failureKind: null,
  revision: 1n,
  updatedAtMs: 5000n,
  tools: [],
  trace: {
    kind: 'procedure',
    purpose: 'quiz',
    parentRunId: null,
    attempt: 2,
    startedAtMs: 1000n,
    finishedAtMs: 5000n,
    input: { text: 'Source material', truncated: true },
    output: { text: '{"questions":[]}', truncated: false }
  },
  usage: { input: 100, output: 20, requests: 2 }
};

test('inspector shows semantic work, duration and usage and discloses bounded payloads', async ({
  react,
  expect
}) => {
  const { screen } = react;

  react.render(<RunHistory runs={[base]} />);
  const step = screen.getByRole('button', {
    name: `${en.AgentRunQuiz} ${en.AgentActivityStepComplete}`
  });

  expect(step).toHaveAttribute('aria-expanded', 'false');
  await react.user.click(step);
  expect(step).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Attempt 2')).toBeVisible();
  expect(screen.getByText('4 s')).toBeVisible();
  expect(screen.getByText('100 input tokens · 20 output tokens · 2 requests')).toBeVisible();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  await react.user.click(screen.getByRole('button', { name: en.AgentRunDetails }));
  expect(await screen.findByRole('textbox', { name: en.AssistantToolInput })).toHaveValue(
    'Source material'
  );
  expect(screen.getByRole('textbox', { name: en.AssistantToolOutput })).toHaveValue(
    '{"questions":[]}'
  );
  expect(screen.getByText(en.AssistantToolTruncated)).toBeVisible();
  expect(screen.queryByText(base.agentId)).not.toBeInTheDocument();
});

test('new running steps open as history arrives while an explicit collapse is retained', async ({
  react,
  expect
}) => {
  const running: Run = { ...base, status: 'running' };
  const next: Run = { ...running, runId: agentRunIdSchema.parse('next') };
  const incoming: Run = { ...running, runId: agentRunIdSchema.parse('incoming') };
  const view = react.render(<RunHistory runs={[running, next]} />);

  await react.user.click(
    react.screen.getAllByRole('button', {
      name: `${en.AgentRunQuiz} ${en['workspace.state.running']}`
    })[0]!
  );
  view.rerender(<RunHistory runs={[running, { ...next, status: 'completed' }, incoming]} />);
  const steps = react.screen.getAllByRole('button', {
    name: `${en.AgentRunQuiz} ${en['workspace.state.running']}`
  });

  expect(steps[0]).toHaveAttribute('aria-expanded', 'false');
  expect(steps[1]).toHaveAttribute('aria-expanded', 'true');
  expect(
    react.screen.getByRole('button', {
      name: `${en.AgentRunQuiz} ${en.AgentActivityStepComplete}`
    })
  ).toHaveAttribute('aria-expanded', 'false');
});

test('sub-steps list beside their parent and work in progress opens at its deepest step', async ({
  react,
  expect
}) => {
  const { screen } = react;
  const root: Run = { ...base, status: 'running' };
  const plan: Run = {
    ...base,
    runId: agentRunIdSchema.parse('plan'),
    trace: { ...base.trace!, purpose: 'plan', parentRunId: base.runId }
  };
  const draft: Run = {
    ...base,
    status: 'running',
    runId: agentRunIdSchema.parse('draft'),
    trace: { ...base.trace!, purpose: 'draft', parentRunId: base.runId }
  };
  const agent: Run = {
    ...base,
    status: 'running',
    runId: agentRunIdSchema.parse('agent'),
    trace: { ...base.trace!, kind: 'agent', purpose: 'flashcards', parentRunId: draft.runId }
  };

  react.render(<RunHistory runs={[root, plan, draft, agent]} />);
  const running = `${en['workspace.state.running']}`;

  expect(screen.getByRole('button', { name: `${en.AgentRunQuiz} ${running}` })).toHaveAttribute(
    'aria-expanded',
    'false'
  );
  expect(
    screen.getByRole('button', { name: `${en.AgentRunPlan} ${en.AgentActivityStepComplete}` })
  ).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: `${en.AgentRunDraft} ${running}` })).toHaveAttribute(
    'aria-expanded',
    'true'
  );
  expect(
    screen.queryByRole('button', { name: `${en.AgentRunFlashcards} ${running}` })
  ).not.toBeInTheDocument();
  await react.user.click(screen.getByRole('button', { name: en.AgentRunDetails }));
  expect(
    await screen.findByRole('button', { name: `${en.AgentRunFlashcards} ${running}` })
  ).toHaveAttribute('aria-expanded', 'true');
});

test('nested expansion choices survive a parent panel unmounting', async ({ react, expect }) => {
  const { screen } = react;
  const child: Run = {
    ...base,
    runId: agentRunIdSchema.parse('nested'),
    trace: { ...base.trace!, purpose: 'plan', parentRunId: base.runId }
  };
  const grandchild: Run = {
    ...base,
    runId: agentRunIdSchema.parse('deeper'),
    trace: { ...base.trace!, purpose: 'draft', parentRunId: child.runId }
  };

  react.render(<RunHistory runs={[base, child, grandchild]} />);
  const parent = screen.getByRole('button', {
    name: `${en.AgentRunPlan} ${en.AgentActivityStepComplete}`
  });

  await react.user.click(parent);
  await react.user.click(screen.getByRole('button', { name: en.AgentRunDetails }));
  const nested = await screen.findByRole('button', {
    name: `${en.AgentRunDraft} ${en.AgentActivityStepComplete}`
  });

  await react.user.click(nested);
  await react.user.click(parent);
  await waitFor(() => expect(nested).not.toBeInTheDocument());
  await react.user.click(parent);
  await react.user.click(screen.getByRole('button', { name: en.AgentRunDetails }));
  expect(
    await screen.findByRole('button', {
      name: `${en.AgentRunDraft} ${en.AgentActivityStepComplete}`
    })
  ).toHaveAttribute('aria-expanded', 'true');
});

test('child work is revealed inside its parent tool, even when snapshots arrive out of order', async ({
  react,
  expect
}) => {
  const { screen } = react;
  const child: Run = {
    ...base,
    runId: agentRunIdSchema.parse('child'),
    trace: {
      ...base.trace!,
      kind: 'agent',
      purpose: 'plan',
      parentRunId: base.runId,
      parentToolCallId: 'tool'
    }
  };

  react.render(
    <RunHistory
      runs={[
        child,
        {
          ...base,
          tools: [{ toolCallId: 'tool', toolName: 'read_settings', status: 'completed' }]
        }
      ]}
    />
  );
  await react.user.click(
    screen.getByRole('button', { name: `${en.AgentRunQuiz} ${en.AgentActivityStepComplete}` })
  );
  expect(
    screen.queryByRole('button', { name: `${en.AgentRunPlan} ${en.AgentActivityStepComplete}` })
  ).not.toBeInTheDocument();
  await react.user.click(screen.getByRole('button', { name: en.AgentRunDetails }));
  const tool = await screen.findByRole('button', {
    name: `${en.AssistantCallReadSettings} ${en.AssistantToolDone}`
  });

  await react.user.click(tool);
  const childButton = await screen.findByRole('button', {
    name: `${en.AgentRunPlan} ${en.AgentActivityStepComplete}`
  });

  expect(
    within(tool.parentElement!).getByRole('button', { name: childButton.textContent! })
  ).toBeVisible();
});

test.extend('locale', 'italian')(
  'retained orphan runs stay inspectable with Italian labels',
  async ({ react, expect }) => {
    const { screen } = react;

    react.render(
      <RunHistory
        runs={[
          {
            ...base,
            runId: agentRunIdSchema.parse('orphan'),
            trace: { ...base.trace!, parentRunId: agentRunIdSchema.parse('expired') }
          }
        ]}
      />
    );
    expect(screen.getByRole('button', { name: 'Creazione del quiz Completato' })).toBeVisible();
    await react.user.click(screen.getByRole('button', { name: 'Creazione del quiz Completato' }));
    expect(screen.getByRole('button', { name: catalogs.italian.AgentRunDetails })).toBeVisible();
  }
);

const failedRun: Run = {
  ...base,
  status: 'failed',
  failureKind: 'model_unavailable',
  tools: [{ toolCallId: 'tool', toolName: 'custom', status: 'failed', errorKind: 'not_found' }]
};

test('a failed step and its failed tool explain their cause in words', async ({
  react,
  expect
}) => {
  const { screen } = react;

  react.render(<RunHistory runs={[failedRun]} />);
  await react.user.click(await screen.findByRole('button', { name: en.AgentRunDetails }));
  expect(await screen.findByText(en.AiFailureModelUnavailable)).toBeVisible();
  await react.user.click(screen.getByRole('button', { name: new RegExp(en.AssistantToolOther) }));
  expect(await screen.findByText(en.AssistantToolFailedNotFound)).toBeVisible();
  expect(screen.queryByText('model_unavailable')).not.toBeInTheDocument();
  expect(screen.queryByText('not_found')).not.toBeInTheDocument();
});

test.for(['auth', 'config', 'model_unavailable'] as const)(
  'the attempt that paused work on a %s refusal waits with it, unlike the one before',
  async (failureKind, { react, expect }) => {
    const earlier: Run = {
      ...base,
      runId: agentRunIdSchema.parse('earlier'),
      executionStatus: 'suspended',
      status: 'failed',
      failureKind
    };
    const last: Run = { ...earlier, runId: agentRunIdSchema.parse('last') };
    const agent: Run = {
      ...last,
      runId: agentRunIdSchema.parse('agent'),
      trace: { ...base.trace!, kind: 'agent', purpose: 'agent', parentRunId: last.runId }
    };
    const { screen } = react;
    const waiting = en['workspace.state.suspended'];

    react.render(<RunHistory runs={[earlier, last, agent]} />);

    expect(screen.getByRole('button', { name: `${en.AgentRunQuiz} ${waiting}` })).toBeVisible();
    expect(screen.getByRole('button', { name: `${en.AgentRunAgent} ${waiting}` })).toBeVisible();
    expect(screen.getAllByText(en.AgentActivityStepFailed)).toHaveLength(1);
  }
);

test.for([
  { executionStatus: 'suspended', failureKind: 'transient' },
  { executionStatus: 'completed', failureKind: 'config' }
] as const)(
  'a $failureKind failure of $executionStatus work stays a failure',
  async (ended, { react, expect }) => {
    const { screen } = react;

    react.render(<RunHistory runs={[{ ...base, ...ended, status: 'failed' }]} />);

    expect(screen.getByText(en.AgentActivityStepFailed)).toBeVisible();
    expect(screen.queryByText(en['workspace.state.suspended'])).not.toBeInTheDocument();
  }
);
