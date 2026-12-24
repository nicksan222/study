import { isComposing } from '@ui-sdk/core';
import type { PrimitiveContext } from '@ui-sdk/core';

interface EscapeContainmentOptions {
  close: (event: KeyboardEvent) => void;
}

/**
 * Keeps Escape inside an open popup, so it closes the popup and not the dialog around it.
 *
 * Study's dialogs still run on Base UI, which listens for Escape on the document and cannot see a
 * UI SDK popup above it. Remove this once dialogs run on UI SDK, which orders its own layers.
 */
export function createEscapeContainment<State extends { open: boolean }>(
  context: PrimitiveContext<any, State, any>,
  { close }: EscapeContainmentOptions
) {
  return {
    /** Goes on the root, which hears the key after the popup inside it. */
    keydown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || isComposing(event)) return;

      const { open } = context.store.get();

      // A popup that already closed on this key prevented its default.
      if (!open && !event.defaultPrevented) return;

      event.preventDefault();
      event.stopPropagation();

      if (open) close(event);
    }
  };
}
