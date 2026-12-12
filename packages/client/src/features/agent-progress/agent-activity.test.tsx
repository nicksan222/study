import { catalogs } from '@study/localization';
import { agentRunIdSchema, executionIdSchema } from '@study/server/api';
import type { AgentProgress } from '@study/server/api';
import { render, screen } from '@testing-library/react';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { AgentActivity } from './activity';

const en = catalogs.english;

const run: AgentProgress = {
  runId: agentRunIdSchema.parse('structured'),
  executionId: executionIdSchema.parse('run'),
  executionStatus: 'running',
  agentId: 'internal-technical-agent',
  mode: 'object',
  text: '{"unfinished":',
  status: 'running',
  failureKind: null,
  revision: 1n,
  updatedAtMs: 1n,
  tools: []
};

test('shows only the active phase without steps, raw output or internal identifiers', async ({
  expect
}) => {
  const fixture = rpcTestTransport(async () => [
    { ...run, runId: 'completed', status: 'completed', phase: 'preparing' },
    { ...run, phase: 'compacting' }
  ]);

  render(<AgentActivity correlationId="request" label="Generating" status="running" />, {
    wrapper: fixture.wrapper
  });
  expect(await screen.findByRole('status', { name: en.AgentActivityCompacting })).toHaveAttribute(
    'data-state',
    'running'
  );
  expect(screen.queryByText('Step 1')).not.toBeInTheDocument();
  expect(screen.queryByLabelText(en.AgentActivitySteps)).not.toBeInTheDocument();
  expect(screen.queryByText(run.agentId)).not.toBeInTheDocument();
  expect(screen.queryByText(run.text)).not.toBeInTheDocument();
  expect(screen.queryByText(en.AgentActivityPreparing)).not.toBeInTheDocument();
});

test('keeps the latest live phase when a newer concurrent run has finished', async ({ expect }) => {
  const fixture = rpcTestTransport(async () => [
    { ...run, phase: 'preparing' },
    { ...run, runId: 'completed', status: 'completed', phase: 'compacting' }
  ]);

  render(<AgentActivity correlationId="request" label="Generating" status="running" />, {
    wrapper: fixture.wrapper
  });
  expect(await screen.findByRole('status', { name: en.AgentActivityPreparing })).toBeVisible();
  expect(screen.queryByText(en.AgentActivityCompacting)).not.toBeInTheDocument();
});

test('authoritative failure overrides stale running phase without animation', async ({
  expect
}) => {
  const fixture = rpcTestTransport(async () => [{ ...run, phase: 'compacting' }]);

  render(<AgentActivity correlationId="request" label="Needs attention" status="failed" />, {
    wrapper: fixture.wrapper
  });
  expect(await screen.findByRole('status', { name: 'Needs attention' })).toHaveAttribute(
    'data-state',
    'attention'
  );
  expect(screen.queryByText(en.AgentActivityCompacting)).not.toBeInTheDocument();
});

test('keeps text drafts out of the compact sidebar activity', async ({ expect }) => {
  const fixture = rpcTestTransport(async () => [
    { ...run, mode: 'text', text: 'A private model draft', phase: 'generating' }
  ]);

  render(<AgentActivity correlationId="request" label="Generating" status="running" />, {
    wrapper: fixture.wrapper
  });
  expect(await screen.findByRole('status', { name: 'Generating' })).toBeVisible();
  expect(screen.queryByText('A private model draft')).not.toBeInTheDocument();
});

test('ignores unfinished previews from an execution that already ended', async ({ expect }) => {
  const fixture = rpcTestTransport(async () => [
    { ...run, executionStatus: 'completed', phase: 'compacting' }
  ]);

  render(<AgentActivity correlationId="request" label="Retrying" status="waiting" />, {
    wrapper: fixture.wrapper
  });
  expect(await screen.findByRole('status', { name: 'Retrying' })).toHaveAttribute(
    'data-state',
    'waiting'
  );
  expect(screen.queryByText(en.AgentActivityCompacting)).not.toBeInTheDocument();
});

test('uses the declared purpose for compact activity without exposing internal names', async ({
  rpc,
  react,
  expect
}) => {
  const { screen } = react;

  rpc.given({
    'workflows.agentProgress': [
      {
        ...run,
        trace: { kind: 'agent', purpose: 'plan', parentRunId: null, attempt: 1, startedAtMs: 1n }
      }
    ]
  });

  react.render(<AgentActivity correlationId="request" label="Generating" status="running" />);
  expect(await screen.findByRole('status', { name: en.AgentRunPlan })).toBeVisible();
  expect(screen.queryByText(run.agentId)).not.toBeInTheDocument();
});
