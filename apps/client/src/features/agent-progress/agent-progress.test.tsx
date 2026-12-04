import { agentRunIdSchema, executionIdSchema } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { AgentProgress } from './index';

const en = catalogs.english;

test.unit.stable(
  'renders intermediate text and tool activity, replaces reconnect snapshots, and releases the viewer',
  async ({ rpcTestTransport, render, screen, expect, act, waitFor }) => {
    const run = {
      runId: agentRunIdSchema.parse('agent'),
      executionId: executionIdSchema.parse('run'),
      executionStatus: 'running',
      agentId: 'reply',
      mode: 'text',
      text: 'First',
      status: 'running',
      failureKind: null,
      revision: 1n,
      updatedAtMs: 1n,
      tools: [
        { toolCallId: 'earlier', toolName: 'read_settings', status: 'completed' },
        { toolCallId: 'call', toolName: 'sources', status: 'running' }
      ]
    };

    let snapshots: unknown = [run];
    const fixture = rpcTestTransport(async () => snapshots);
    const mounted = render(<AgentProgress executionId={executionIdSchema.parse('run')} />, {
      wrapper: fixture.wrapper
    });
    const receive = async (value: unknown) => {
      snapshots = value;
      await fixture.notify();
    };

    await screen.findByText('First');
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText(en.AssistantToolWorking)).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `${en.AssistantCallReadSettings} ${en.AssistantToolDone}`
      })
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByRole('button')).toHaveLength(2);
    await act(() => receive([{ ...run, text: 'First second', revision: 2n }]));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: en.AgentStreamingPreview })).toHaveTextContent(
        'First second'
      )
    );
    expect(screen.queryByText('FirstFirst second')).not.toBeInTheDocument();
    await act(() =>
      receive([
        {
          ...run,
          text: 'First second',
          status: 'completed',
          executionStatus: 'completed',
          revision: 3n
        }
      ])
    );
    expect(
      await screen.findByRole('region', { name: en['workspace.state.completed'] })
    ).toBeInTheDocument();
    expect(screen.queryByText(en.AgentStreamingPreview)).not.toBeInTheDocument();
    mounted.unmount();
  }
);

test.unit.stable(
  'does not expose raw structured output as a finished document',
  async ({ rpcTestTransport, render, waitFor, expect, screen }) => {
    const fixture = rpcTestTransport(async () => [
      {
        runId: agentRunIdSchema.parse('structured'),
        executionId: executionIdSchema.parse('run'),
        executionStatus: 'running',
        agentId: 'quiz',
        mode: 'object',
        text: '{"unfinished":',
        status: 'running',
        failureKind: null,
        revision: 1n,
        updatedAtMs: 1n,
        tools: []
      }
    ]);

    render(<AgentProgress executionId={executionIdSchema.parse('run')} />, {
      wrapper: fixture.wrapper
    });
    await waitFor(() => expect(screen.queryByText('{"unfinished":')).not.toBeInTheDocument());
  }
);
