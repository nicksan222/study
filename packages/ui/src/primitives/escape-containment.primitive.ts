import type { KeyboardEvent } from 'react';

interface PopupController {
  isOpen: () => boolean;
  close: (options: { reason: 'escape-key'; event: Event }) => boolean;
}

/**
 * Keeps Escape inside an open popup, so it closes the popup and not the dialog around it.
 *
 * Study's dialogs still run on Base UI, which listens for Escape on the document and cannot see a
 * UI SDK popup above it. Remove this once dialogs run on UI SDK, which orders its own layers.
 */
export function createEscapeContainment(controller: PopupController) {
  return {
    triggerProps: {
      onKeyDown(event: KeyboardEvent) {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || !controller.isOpen()) return;

        event.preventDefault();
        event.stopPropagation();
        controller.close({ reason: 'escape-key', event: event.nativeEvent });
      }
    },
    contentProps: {
      /** The popup's own handler on the same element still closes it. */
      onKeyDown(event: KeyboardEvent) {
        if (event.key === 'Escape') event.stopPropagation();
      }
    }
  };
}
