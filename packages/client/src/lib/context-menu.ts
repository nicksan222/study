import type { MouseEvent as ReactMouseEvent } from 'react';

export { appUrl } from './host.ts';

/**
 * Marks a region's right-click behavior for every Study context menu above it:
 * `native` keeps the browser's own menu (cut, copy, paste, spelling) and `none`
 * shows no menu at all, for surfaces where a menu has nothing useful to offer.
 */
export type ContextMenuRegion = 'native' | 'none';

export const contextMenuRegion = (region: ContextMenuRegion) => ({
  'data-context-menu': region
});

const nativeTargets = [
  '[data-context-menu="native"]',
  'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"])',
  'textarea',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]'
].join(',');

/** Classifies a right-click so menus defer to editing and selected text. */
function contextMenuTargetRegion(event: {
  target: EventTarget | null;
}): ContextMenuRegion | undefined {
  const target = event.target instanceof Element ? event.target : null;

  if (!target) return undefined;

  const marked = target.closest('[data-context-menu]');
  const region = marked?.getAttribute('data-context-menu');

  if (region === 'none') return 'none';

  if (target.closest(nativeTargets)) return 'native';

  const selection = globalThis.getSelection?.();

  if (selection && !selection.isCollapsed && selection.containsNode(target, true)) return 'native';

  return undefined;
}

/**
 * `onContextMenu` for a Base UI context menu trigger: leaves text fields and
 * selections to the native menu, suppresses `none` regions, yields to any
 * nested handler that already took the event, and ignores right-clicks that
 * React bubbled up from portaled popups such as dialogs and listboxes.
 */
export function deferContextMenu(
  event: ReactMouseEvent & { preventBaseUIHandler: () => void }
): void {
  if (event.defaultPrevented) {
    event.preventBaseUIHandler();

    return;
  }

  const { currentTarget, target } = event;

  if (target instanceof Node && !currentTarget.contains(target)) {
    event.preventBaseUIHandler();

    return;
  }

  const region = contextMenuTargetRegion(event);

  if (!region) return;

  event.preventBaseUIHandler();

  // Base UI also cancels the native menu from a document listener.
  if (region === 'native') event.stopPropagation();
  else event.preventDefault();
}

/** Copies plain text for menu actions such as "Copy link" or "Copy title". */
export async function copyText(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

/** A Markdown link to an in-app URL, with the label's brackets escaped so it stays one link. */
export function markdownLink(label: string, url: string): string {
  return `[${label.replace(/[[\]\\]/g, '\\$&')}](${url.replaceAll('(', '%28').replaceAll(')', '%29')})`;
}

/** Quotes text as a Markdown block quote, keeping blank lines inside the quote. */
export function markdownQuote(text: string): string {
  return text
    .trim()
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');
}
