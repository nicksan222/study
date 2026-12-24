import type { FocusEvent } from 'react';

/**
 * Returns focus to a popup's trigger after the popup closes.
 *
 * Callers commonly disable a control while the chosen value saves. The browser cannot focus a
 * disabled trigger and drops focus that is already on it, so the popup's own return would land on
 * the trigger or the page depending on which happens first. The restore waits until the trigger is
 * enabled again and shows the focus ring only after a keyboard close.
 *
 * Create one per mounted control and keep it for the control's lifetime.
 */
export function createReturnFocus() {
  let trigger: HTMLButtonElement | null = null;
  let content: HTMLElement | null = null;
  let open = false;
  let pending: FocusOptions | null = null;

  /** Focuses the trigger once it can take focus, unless focus has since moved elsewhere. */
  function restore() {
    if (!trigger || !pending || open) return;

    const { activeElement, body } = trigger.ownerDocument;

    if (activeElement === trigger) return;

    if (activeElement && activeElement !== body && !content?.contains(activeElement)) {
      pending = null;

      return;
    }

    if (!trigger.disabled) trigger.focus(pending);
  }

  return {
    onOpenChange(nextOpen: boolean, details: { source: string }) {
      open = nextOpen;
      pending = nextOpen
        ? null
        : { preventScroll: true, focusVisible: details.source === 'keyboard' };

      if (pending) queueMicrotask(restore);
    },
    triggerProps: {
      ref(element: HTMLButtonElement | null) {
        trigger = element;

        if (!element) return;

        const observer = new MutationObserver(restore);

        observer.observe(element, { attributes: true, attributeFilter: ['disabled'] });

        return () => {
          observer.disconnect();
          trigger = null;
        };
      },
      /** Leaving the enabled trigger ends the restore; losing focus to disablement keeps it. */
      onBlur(event: FocusEvent<HTMLButtonElement>) {
        if (!event.currentTarget.disabled) pending = null;
      }
    },
    contentProps: {
      /** The restore above replaces the library's own focus return. */
      finalFocus: 'none' as const,
      ref(element: HTMLElement | null) {
        content = element;
      }
    }
  };
}
