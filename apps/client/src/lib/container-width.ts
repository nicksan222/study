import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** Widths at which a page shows its side panel beside the content. */
export const sidePanelWidth = 960;

/** Widths below which a practice workspace presents its context panel as a bottom sheet. */
export const contextSheetWidth = 600;

/**
 * Follows the width of the element that contains the element given `workspace`, attaching
 * when that element mounts, whenever that is. When the container becomes too narrow for the
 * side panel while focus is inside it, focus returns to the panel's toggle, unless
 * `keepsFocus` says the learner chose the panel's state themselves.
 */
export function useContainerWidth({
  panel,
  toggle,
  keepsFocus
}: {
  panel: RefObject<HTMLElement | null>;
  toggle: RefObject<HTMLElement | null>;
  keepsFocus?: () => boolean;
}) {
  const [width, setWidth] = useState(0);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const keeps = useRef(keepsFocus);
  const workspace = useCallback((element: HTMLElement | null) => {
    setContainer(element?.parentElement ?? null);
  }, []);

  keeps.current = keepsFocus;

  useLayoutEffect(() => {
    if (!container) return;

    const measure = () => {
      const next = container.clientWidth;

      if (
        next < sidePanelWidth &&
        !keeps.current?.() &&
        panel.current?.contains(document.activeElement)
      )
        toggle.current?.focus();

      setWidth(next);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(container);

    return () => observer.disconnect();
  }, [container, panel, toggle]);

  return { workspace, width };
}
