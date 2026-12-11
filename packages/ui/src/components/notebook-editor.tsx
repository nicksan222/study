import { useLayoutEffect, useState } from 'react';
import type { ComponentProps, CSSProperties, ReactNode, RefObject } from 'react';

import { Badge } from './badge';
import { DialogPopup } from './dialog';
import { PreviousButton } from './navigation-button';
import { semanticPart as part } from './semantic-part';

function notebookBounds(anchor: HTMLElement | null) {
  const notebook = anchor?.closest('.workspace-desk-notebook');
  const viewport = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  const rect = notebook?.getBoundingClientRect() ?? viewport;
  const board = notebook?.querySelector('.workspace-desk-board')?.getBoundingClientRect() ?? rect;
  const host = notebook?.querySelector('.workspace-desk-navigation-host')?.getBoundingClientRect();

  return { notebook, rect, board, host };
}

function visibleBounds(anchor: HTMLElement | null): CSSProperties {
  const { rect, board, host } = notebookBounds(anchor);
  // DOM rectangles use physical pixels; the portal inherits the application's CSS zoom.
  const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  // Use the available screen on compact layouts rather than squeezing writing
  // beside an expanded sidebar.
  const compact = board.width / zoom < 384;
  const writing = compact ? { left: 0, width: window.innerWidth } : board;
  const left = Math.max(0, writing.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(
    writing.left + writing.width,
    (!compact && host?.right) || Number.POSITIVE_INFINITY
  );
  const width = Math.min(right - left, window.innerWidth - left);
  // Zoom can make the shell taller than the viewport; keep return/save controls visible.
  const height = Math.min(rect.height, (window.visualViewport?.height ?? window.innerHeight) - top);

  return {
    '--notebook-editor-left': `${left / zoom}px`,
    '--notebook-editor-top': `${top / zoom}px`,
    '--notebook-editor-width': `${width / zoom}px`,
    '--notebook-editor-height': `${height / zoom}px`
  } as CSSProperties;
}

/** Edits writing in place of its notebook while the dialog owns focus, dismissal and scroll locking. */
function Popup({
  anchor,
  open,
  ...props
}: Omit<ComponentProps<typeof DialogPopup>, 'variant' | 'style'> & {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
}) {
  const [bounds, setBounds] = useState<CSSProperties>();

  useLayoutEffect(() => {
    if (!open) return;

    const { notebook } = notebookBounds(anchor.current);
    const measure = () => setBounds(visibleBounds(anchor.current));

    measure();
    const observer =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);

    if (notebook) observer?.observe(notebook);

    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [anchor, open]);

  return (
    <DialogPopup
      {...props}
      variant="notebook-editor"
      style={bounds}
      bottomStickOnMobile={false}
      showCloseButton={false}
    />
  );
}

function Back(
  props: Omit<ComponentProps<typeof PreviousButton>, 'className' | 'size' | 'variant'>
) {
  return <PreviousButton {...props} className="notebook-editor-back" size="sm" variant="ghost" />;
}

/** Names the edited writing beside the format toggle that switches its editing surface. */
function Subject({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <Badge className="notebook-editor-subject">
      <span className="notebook-editor-subject-title">{title}</span>
      <span aria-hidden="true">·</span>
      {children}
    </Badge>
  );
}

function Format({
  pressed,
  ...props
}: Omit<ComponentProps<'button'>, 'className' | 'type' | 'aria-pressed'> & { pressed: boolean }) {
  return (
    <button {...props} type="button" className="notebook-editor-format" aria-pressed={pressed} />
  );
}

export const NotebookEditor = {
  Popup,
  Back,
  Subject,
  Format,
  Header: part('header', 'notebook-editor-header'),
  Body: part('div', 'notebook-editor-body'),
  Text: part('textarea', 'notebook-editor-text'),
  Footer: part('footer', 'notebook-editor-footer'),
  Feedback: part('div', 'notebook-editor-feedback'),
  Status: part('span', 'notebook-editor-status')
};
