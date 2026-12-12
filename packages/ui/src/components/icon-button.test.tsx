import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { test, vi, expect } from 'vite-plus/test';

import { IconButton } from './icon-button';
import { TooltipProvider } from './tooltip';

test('keeps disabled action help reachable without enabling its action', async () => {
  const activate = vi.fn();
  const user = userEvent.setup();

  render(
    <TooltipProvider delay={0}>
      <IconButton label="Previous version" disabled onClick={activate} />
    </TooltipProvider>
  );
  const button = screen.getByRole('button', { name: 'Previous version' });

  expect(button).toBeDisabled();
  await user.tab();
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Previous version');
  await user.click(button);
  expect(activate).not.toHaveBeenCalled();
});
