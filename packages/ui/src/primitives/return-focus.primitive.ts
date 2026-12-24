import { keepFocus } from '@ui-sdk/core';
import type { PrimitiveContext } from '@ui-sdk/core';

interface ReturnFocusOptions {
  /** The part that takes focus back. Read when focus returns, so it may render later. */
  target: () => HTMLElement | undefined;
}

/**
 * Returns focus to a control that its own change disabled.
 *
 * Callers commonly disable a control while the chosen value saves, and the browser drops focus from
 * a disabled element. Once the control is enabled again focus goes back, unless it has moved
 * elsewhere in the meantime.
 */
export function createReturnFocus(
  context: PrimitiveContext<{ disabled?: boolean }, any, any>,
  { target }: ReturnFocusOptions
) {
  let held = false;
  let disabled = context.options().disabled ?? false;

  context.onOptions((options) => {
    const enabled = disabled && !options.disabled;

    disabled = options.disabled ?? false;

    if (!enabled || !held) return;

    held = false;
    keepFocus(target);
  });

  return {
    /** Remembers that the control had focus when its value changed. */
    hold() {
      held = true;
    },
    release() {
      held = false;
    },
    /** Leaving the target ends the hold; a target that lost focus by being disabled keeps it. */
    focusout(event: FocusEvent) {
      const element = target();

      if (element && event.target === element && !element.matches(':disabled')) held = false;
    }
  };
}
