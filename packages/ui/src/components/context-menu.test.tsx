import { fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { test, expect } from 'vite-plus/test';

import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger,
  ContextMenuTrigger
} from './context-menu';

test.for([false, true])('preserves trigger class callbacks with fill %s', (fill) => {
  render(
    <ContextMenu>
      <ContextMenuTrigger
        fill={fill}
        className={() => 'state-dependent'}
        aria-label="Menu surface"
      />
    </ContextMenu>
  );

  const trigger = screen.getByLabelText('Menu surface');

  expect(trigger).toHaveClass('state-dependent');
  expect(trigger.classList.contains('h-full')).toBe(fill);
});

test('opens nested submenus from the keyboard', async () => {
  render(
    <ContextMenu>
      <ContextMenuTrigger>Surface</ContextMenuTrigger>
      <ContextMenuPopup>
        <ContextMenuSubmenu>
          <ContextMenuSubmenuTrigger>Move to</ContextMenuSubmenuTrigger>
          <ContextMenuSubmenuPopup>
            <ContextMenuItem>Biology</ContextMenuItem>
          </ContextMenuSubmenuPopup>
        </ContextMenuSubmenu>
      </ContextMenuPopup>
    </ContextMenu>
  );

  fireEvent.contextMenu(screen.getByText('Surface'));
  const trigger = await screen.findByRole('menuitem', { name: 'Move to' });

  trigger.focus();
  await userEvent.keyboard('{ArrowRight}');
  expect(await screen.findByRole('menuitem', { name: 'Biology' })).toBeInTheDocument();
});
