import { useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';

/** One generation dialog: it closes when the page changes and ignores what a closed session accepts. */
export function useGenerationDialog(onOpenChange?: (open: boolean) => void) {
  const [open, setOpen] = useState(false);
  const session = useRef(0);
  const request = useRef<AbortController | undefined>(undefined);
  const trigger = useRef<HTMLButtonElement>(null);
  const launchHref = useRef<string | undefined>(undefined);
  const router = useRouter();
  const instance = session.current;
  const close = useCallback(() => {
    session.current++;
    request.current?.abort();
    request.current = undefined;
    launchHref.current = undefined;
    setOpen(false);
    onOpenChange?.(false);
  }, [onOpenChange]);

  useEffect(
    () =>
      router.subscribe('onBeforeNavigate', ({ hrefChanged }) => {
        if (hrefChanged && launchHref.current !== undefined) close();
      }),
    [close, router]
  );

  return {
    open,
    instance,
    trigger,
    changeOpen: (next: boolean) => {
      if (next) {
        launchHref.current = router.history.location.href;
        setOpen(true);
        onOpenChange?.(true);
      } else close();
    },
    trackRequest: (controller: AbortController | undefined) => {
      if (session.current === instance) request.current = controller;
    },
    closeAccepted: () => {
      if (session.current !== instance || launchHref.current !== router.history.location.href)
        return false;

      close();

      return true;
    }
  } as const;
}

/** Where focus returns: a sidebar launcher can be hidden by a viewport change while its dialog is open. */
export function focusAfterGeneration(trigger: HTMLButtonElement | null) {
  const drawer = trigger?.closest('[hidden]')?.querySelector<HTMLElement>('nav[id]');

  if (!drawer) return trigger ?? true;

  return (
    drawer.ownerDocument.querySelector<HTMLElement>(
      `main button[aria-controls="${CSS.escape(drawer.id)}"]`
    ) ?? true
  );
}
