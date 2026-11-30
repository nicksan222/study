import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** Widths at which a page shows its side panel beside the content. */
export const sidePanelWidth = 960;

/**
 * Follows the width of the element that contains `workspace`. When the container becomes too
 * narrow for the side panel while focus is inside it, focus returns to the panel's toggle,
 * unless `keepsFocus` says the learner chose the panel's state themselves.
 */
export function useContainerWidth({
  workspace,
  panel,
  toggle,
  keepsFocus
}: {
  workspace: RefObject<HTMLElement | null>;
  panel: RefObject<HTMLElement | null>;
  toggle: RefObject<HTMLElement | null>;
  keepsFocus?: () => boolean;
}) {
  const [width, setWidth] = useState(0);
  const keeps = useRef(keepsFocus);

  keeps.current = keepsFocus;

  useLayoutEffect(() => {
    const container = workspace.current?.parentElement;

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
  }, [workspace, panel, toggle]);

  return width;
}
