import { agentProgressPageSchema } from '@study/contracts';
import { test } from '@study/testing';
import { Schema } from 'effect';

import type { AssistantHarness } from '#client/test/assistant.tsx';

function progress(status: 'running' | 'completed' | 'failed' | 'cancelled' = 'completed') {
  return Schema.decodeUnknownSync(agentProgressPageSchema)([
    {
      runId: 'tools-run',
      executionId: 'execution',
      executionStatus:
        status === 'cancelled' ? 'cancelled' : status === 'running' ? 'running' : 'completed',
      agentId: 'assistant',
      mode: 'text',
      status,
      failureKind: status === 'failed' ? 'not_found' : null,
      text: 'Saved.',
      revision: 1n,
      updatedAtMs: 20n,
      tools: [
        {
          toolCallId: 'read-1',
          toolName: 'read_settings',
          status: status === 'failed' ? 'failed' : status,
          input: { text: '{}', truncated: false },
          output:
            status === 'completed'
              ? { text: '{"review":{"newCardsPerDay":12}}', truncated: false }
              : undefined,
          errorKind: status === 'failed' ? 'not_found' : undefined,
          startedAtMs: 1n,
          finishedAtMs: status === 'running' ? undefined : 20n
        }
      ]
    }
  ]);
}

function savedThread() {
  return {
    items: [message('user', 'Check settings.', 1n), message('assistant', 'Saved.', 2n)],
    next: null
  };
}

let api: AssistantHarness['api'];

let message: AssistantHarness['message'];

let mountAssistant: AssistantHarness['mountAssistant'];

test.unit.beforeEach(({ assistant }) => {
  api = assistant.api;
  message = assistant.message;
  mountAssistant = assistant.mountAssistant;
});

test.unit.stable(
  'saved calls expand with real inputs and results and reload with the exact reply version',
  async ({ screen, expect, fireEvent }) => {
    api.thread.mockResolvedValue(savedThread());
    api.progress.mockResolvedValue(progress());
    const view = await mountAssistant();

    expect(await screen.findByText('Actions completed · 1')).toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: /^Read settings 1 section Completed/ });

    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(panel(trigger)).not.toBeVisible();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(panel(trigger)).toBeVisible();
    expect(panel(trigger)).toHaveTextContent('Input{}');
    expect(panel(trigger)).toHaveTextContent('Resultreview: {"newCardsPerDay":12}');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(api.provenance).toHaveBeenCalledWith({ noteId: 91n, messageId: 2n, versionId: 2n });
    expect(api.progress).toHaveBeenCalledWith({ correlationId: 'reply' });
    fireEvent.click(trigger);
    view.unmount();
    await mountAssistant();
    expect(await screen.findByRole('button', { name: /^Read settings/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  }
);

test.unit.stable(
  'open tool details stay open when streaming settles into the saved reply',
  async ({ screen, fireEvent, expect, act }) => {
    api.thread.mockResolvedValue({
      items: [message('user', 'Check settings.', 1n), message('assistant', '', 2n, true)],
      next: null
    });
    api.progress.mockResolvedValue(progress('running'));
    const { notify } = await mountAssistant();
    const trigger = await screen.findByRole('button', { name: /^Read settings Running/ });

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    api.progress.mockResolvedValue(progress());
    api.thread.mockResolvedValue(savedThread());
    await act(async () => {
      await notify();
    });
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Read settings 1 section Completed/ })).toBe(
      trigger
    );
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(panel(trigger)).toHaveTextContent('Resultreview: {"newCardsPerDay":12}');
  }
);

test.unit.stable.for(['failed', 'cancelled'] as const)(
  'settles %s calls honestly without a fake result',
  async (status, { screen, expect, fireEvent }) => {
    api.thread.mockResolvedValue(savedThread());
    const snapshot = progress(status);

    // A terminal run can fence the final tool event, leaving its stored status running.
    api.progress.mockResolvedValue(
      snapshot.map((run) => ({
        ...run,
        tools: run.tools.map((tool) => ({ ...tool, status: 'running' }))
      }))
    );
    await mountAssistant();
    const trigger = await screen.findByRole('button', {
      name: status === 'failed' ? /^Read settings Failed/ : /^Read settings Stopped/
    });

    if (trigger.getAttribute('aria-expanded') === 'false') fireEvent.click(trigger);

    expect(panel(trigger)).toBeVisible();
    expect(panel(trigger)).not.toHaveTextContent('Result');
    expect(panel(trigger)).toHaveTextContent(
      status === 'failed' ? 'ErrorThat item couldn’t be found.' : 'No result was returned.'
    );
  }
);

test.unit.stable(
  'repeated calls stay separate, and large or unsafe result text stays a bounded preview',
  async ({ screen, expect, fireEvent, within }) => {
    api.thread.mockResolvedValue(savedThread());
    const data = progress();
    const tool = data[0]!.tools[0]!;

    api.progress.mockResolvedValue(
      Schema.decodeUnknownSync(agentProgressPageSchema)([
        {
          ...data[0],
          tools: [
            tool,
            {
              ...tool,
              toolCallId: 'read-2',
              output: { text: '<script>window.bad=true</script>', truncated: true }
            }
          ]
        }
      ])
    );
    const { container } = await mountAssistant();
    const rows = await screen.findAllByRole('button', { name: /^Read settings/ });

    expect(rows).toHaveLength(2);
    fireEvent.click(rows[1]!);
    expect(rows[0]).toHaveAttribute('aria-expanded', 'false');
    expect(panel(rows[1]!)).toHaveTextContent('<script>window.bad=true</script>');
    expect(container.querySelector('script')).toBeNull();
    expect(within(panel(rows[1]!)).getByText('Preview shortened for large content.')).toBeVisible();
    expect(within(panel(rows[0]!)).queryByText('Preview shortened for large content.')).toBeNull();
  }
);

test.unit.stable(
  'receives later tool activity after an initially empty live snapshot',
  async ({ waitFor, expect, act, screen }) => {
    api.thread.mockResolvedValue({
      items: [message('user', 'Check settings.', 1n), message('assistant', '', 2n, true)],
      next: null
    });
    api.progress.mockResolvedValue([]);
    const { notify } = await mountAssistant();

    await waitFor(() => expect(api.progress).toHaveBeenCalled());
    api.progress.mockResolvedValue(progress('running'));
    await act(async () => {
      await notify();
    });
    expect(await screen.findByText('Read settings')).toBeInTheDocument();
  }
);

test.unit.stable(
  'legacy calls without stored details remain inspectable',
  async ({ screen, fireEvent, expect }) => {
    api.thread.mockResolvedValue(savedThread());
    const data = progress();

    api.progress.mockResolvedValue(
      data.map((run) => ({
        ...run,
        tools: [{ toolCallId: 'legacy-1', toolName: 'retired_tool', status: 'completed' }]
      }))
    );
    await mountAssistant();
    const trigger = await screen.findByRole('button', { name: /^Study action retired_tool/ });

    fireEvent.click(trigger);
    expect(panel(trigger)).toHaveTextContent('Details were not recorded for this call.');
    expect(panel(trigger)).not.toHaveTextContent('Input');
    expect(panel(trigger)).not.toHaveTextContent('Result');
  }
);

test.unit.stable(
  'failed activity requests offer a retry that loads the saved calls',
  async ({ fireEvent, screen, expect, waitFor }) => {
    api.thread.mockResolvedValue(savedThread());
    api.progress.mockRejectedValueOnce(new Error('Disconnected')).mockResolvedValue(progress());
    await mountAssistant();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Read settings')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    );
  }
);

function panel(trigger: HTMLElement) {
  return document.getElementById(trigger.getAttribute('aria-controls')!)!;
}
