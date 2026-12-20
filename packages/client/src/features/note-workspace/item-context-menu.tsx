import { OpenIcon } from '@study/icons';
import { ContextMenu, ContextMenuTrigger, ContextMenuPopup, ContextMenuItem } from '@study/ui';
import { cloneElement, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { deferContextMenu } from '#client/lib/context-menu.ts';

export function ItemContextMenu({
  children,
  target,
  label,
  disabled = false,
  actions,
  dialogOpen = false
}: {
  children: ReactNode;
  target: ReactElement<{ 'aria-label'?: string }>;
  label: string;
  disabled?: boolean;
  actions?: ReactNode;
  dialogOpen?: boolean;
}) {
  const trigger = useRef<HTMLDivElement>(null);

  return (
    <ContextMenu>
      <ContextMenuTrigger
        ref={trigger}
        render={<div />}
        tabIndex={-1}
        onContextMenu={deferContextMenu}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuPopup
        finalFocus={
          dialogOpen
            ? false
            : () => trigger.current?.querySelector<HTMLElement>('button, a') ?? null
        }
      >
        <ContextMenuItem render={cloneElement(target, { 'aria-label': label })} disabled={disabled}>
          <OpenIcon aria-hidden="true" />
          {label}
        </ContextMenuItem>
        {actions}
      </ContextMenuPopup>
    </ContextMenu>
  );
}
