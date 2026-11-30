import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { createPortal } from 'react-dom';

/** Page identity a route shows in the shell top bar instead of its section title. */
export type PageTopbar = {
  title: string;
  icon?: ReactNode;
  kind?: ReactNode;
};

const Topbar = createContext<{
  page?: PageTopbar;
  setPage: Dispatch<SetStateAction<PageTopbar | undefined>>;
  slot: HTMLElement | null;
  setSlot: (slot: HTMLElement | null) => void;
}>({ setPage: () => {}, slot: null, setSlot: () => {} });

/** Connects the shell's top bar with the page that fills it. */
export function TopbarScope({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<PageTopbar | undefined>();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ page, setPage, slot, setSlot }), [page, slot]);

  return <Topbar value={value}>{children}</Topbar>;
}

/** The open page's identity and the ref the top bar gives the element that holds its commands. */
export function useTopbar() {
  const { page, setSlot } = useContext(Topbar);

  return { page, actionsRef: setSlot };
}

/** Shows the page's own identity in the shell top bar while the page is mounted. Memoize `page`. */
export function usePageTopbar(page: PageTopbar | undefined) {
  const { setPage } = useContext(Topbar);

  useLayoutEffect(() => {
    setPage(page);
  }, [setPage, page]);

  useLayoutEffect(() => () => setPage(undefined), [setPage]);
}

/** The element holding page commands; menus opened from them portal here to share its zoomed coordinates. */
export function useTopbarActionsContainer() {
  return useContext(Topbar).slot;
}

/** Page commands that belong at the end of the shell's top bar. */
export function InTopbarActions({ children }: { children: ReactNode }) {
  const { slot } = useContext(Topbar);

  return slot ? createPortal(children, slot) : null;
}
