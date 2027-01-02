import type { ErrorKind } from '@study/server/api';
import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

function Probe({ failure }: { failure?: ErrorKind }) {
  return <AiReadinessNotice tier="tiny" state={useAiReadiness('tiny')} failure={failure} />;
}

test('an unreadable AI setup stays announced and reads again only on request', async ({
  expect
}) => {
  const reads: string[] = [];
  const unreadable = (tag: string) => async () => {
    reads.push(tag);

    throw new Error('unreachable');
  };
  const fixture = rpcHandlersTransport({
    'auth.status': unreadable('status'),
    'auth.providers': unreadable('providers'),
    'settings.llmSettings': unreadable('settings')
  });

  render(<Probe />, { wrapper: fixture.wrapper });

  const retry = await screen.findByRole('button', { name: 'Retry' });
  const settled = reads.length;

  await act(async () => {});

  expect(retry).toBeInTheDocument();
  expect(reads).toHaveLength(settled);

  await userEvent.click(retry);
  await screen.findByRole('button', { name: 'Retry' });

  expect(reads.slice(settled).toSorted()).toEqual(['providers', 'settings', 'status']);
});

test('the retry keeps focus while the setup is read again', async ({ expect }) => {
  let read = Promise.reject<never>(new Error('unreachable'));
  let reads = 0;
  const unreadable = () => {
    reads++;

    return read;
  };
  const fixture = rpcHandlersTransport({
    'auth.status': unreadable,
    'auth.providers': unreadable,
    'settings.llmSettings': unreadable
  });

  render(<Probe />, { wrapper: fixture.wrapper });
  const retry = await screen.findByRole('button', { name: 'Retry' });
  const pending = Promise.withResolvers<never>();

  read = pending.promise;
  await userEvent.click(retry);
  expect(await screen.findByText('Checking AI provider…')).toBeVisible();
  expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute('aria-disabled', 'true');
  const started = reads;

  await userEvent.click(retry);
  expect(reads).toBe(started);

  pending.reject(new Error('unreachable'));
  expect(await screen.findByText('Couldn’t check your AI provider settings.')).toBeVisible();
  expect(retry).toHaveFocus();
  expect(retry).not.toHaveAttribute('aria-disabled', 'true');
});

const signedOut = { signedIn: false, email: null, sharing: false };

const account = { provider: 1 as const };

const anthropic = { provider: 'anthropic' };

const keys = [{ id: 'anthropic', name: 'Anthropic', configured: true }];

test.for([
  {
    cause: 'no account is connected',
    status: signedOut,
    message: 'Set up an AI provider in Settings to use this.'
  },
  {
    cause: 'plan use is off',
    status: { ...signedOut, signedIn: true },
    message: 'Plan use is off. Allow it in Settings to use this.'
  },
  {
    cause: 'the sign-in expired',
    status: { ...signedOut, provider: 'openrouter-signin' as const },
    message: 'Your AI provider sign-in expired. Sign in again in Settings.'
  },
  {
    cause: 'the key has no model',
    status: signedOut,
    tier: anthropic,
    providers: keys,
    message: 'Choose an AI model in Settings to use this.'
  },
  {
    cause: 'the key is missing',
    status: { ...signedOut, provider: 'openrouter-signin' as const },
    tier: anthropic,
    message: 'Set up an AI provider in Settings to use this.'
  }
])('says what to set up when $cause', async ({ status, tier, providers, message }, { expect }) => {
  const fixture = rpcHandlersTransport({
    'auth.status': async () => status,
    'auth.providers': async () => providers ?? [],
    'settings.llmSettings': async () => ({
      tiny: tier ?? account,
      medium: account,
      smart: account
    })
  });

  render(<Probe />, { wrapper: fixture.wrapper });

  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getByRole('button', { name: /Open Settings/ })).toBeVisible();
});

test('leaves the way to Settings to a failure that already offers it', async ({ expect }) => {
  const fixture = rpcHandlersTransport({
    'auth.status': async () => signedOut,
    'auth.providers': async () => [],
    'settings.llmSettings': async () => ({ tiny: account, medium: account, smart: account })
  });
  const { rerender } = render(<Probe failure="transient" />, { wrapper: fixture.wrapper });

  expect(await screen.findByRole('button', { name: /Open Settings/ })).toBeVisible();

  rerender(<Probe failure="auth" />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
