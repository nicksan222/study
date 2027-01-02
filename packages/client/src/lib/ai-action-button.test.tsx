import { catalogs } from '@study/localization';
import { TooltipProvider } from '@study/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as AiActionModule from './ai-action-button.tsx';

let AiActionButton: typeof AiActionModule.AiActionButton;

import type { AiReadiness } from './ai-readiness';

let currentReadiness: AiReadiness;

test.beforeEach(async ({ moduleMocks }) => {
  currentReadiness = 'ready';
  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: () => currentReadiness }))
  );
  ({ AiActionButton } = await import('./ai-action-button.tsx'));
});

test('blocks each unavailable state and becomes actionable after setup', async ({ expect }) => {
  const click = vi.fn();
  const user = userEvent.setup();
  const view = (key: number) => (
    <TooltipProvider delay={0}>
      <AiActionButton key={key} tier="medium" label="Generate" onClick={click} />
    </TooltipProvider>
  );

  currentReadiness = 'checking';
  const unread = () => new Promise<never>(() => {});
  const fixture = rpcHandlersTransport({
    'auth.status': unread,
    'auth.providers': unread,
    'settings.llmSettings': unread
  });
  const mounted = render(view(0), { wrapper: fixture.wrapper });

  for (const [index, readiness] of (['checking', 'unavailable', 'setup'] as const).entries()) {
    currentReadiness = readiness;
    mounted.rerender(view(index));
    const button = screen.getByRole('button', { name: 'Generate' });

    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(click).not.toHaveBeenCalled();
    await user.hover(button.parentElement!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      catalogs.english[
        readiness === 'checking'
          ? 'AiReadinessChecking'
          : readiness === 'unavailable'
            ? 'AiReadinessUnavailable'
            : 'AiReadinessSetup'
      ]
    );
    await user.unhover(button.parentElement!);
  }

  currentReadiness = 'ready';
  mounted.rerender(view(4));
  const button = screen.getByRole('button', { name: 'Generate' });

  expect(button).toBeEnabled();
  await user.click(button);
  expect(click).toHaveBeenCalledOnce();
});
