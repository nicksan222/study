import { createContext, useContext, useLayoutEffect, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { createPortal } from 'react-dom';

/** Page identity a route shows in the shell top bar instead of its section title. */
export type PageTopbar = {
  title: string;
  icon?: ReactNode;
  kind?: ReactNode;
};

type PageTopbarSlot = {
  set: Dispatch<SetStateAction<PageTopbar | undefined>>;
  actions: HTMLElement | null;
};

const PageTopbarContext = createContext<PageTopbarSlot>({ set: () => {}, actions: null });

/** Shell state for the routed page's top bar identity and its action slot. */
export function usePageTopbarState() {
  const [page, setPage] = useState<PageTopbar | undefined>();
  const [actions, setActions] = useState<HTMLElement | null>(null);

  return { page, setPage, actions, setActions };
}

export const PageTopbarProvider = PageTopbarContext.Provider;

/** Shows the page's own identity in the shell top bar while the page is mounted. Memoize `topbar`. */
export function usePageTopbar(topbar: PageTopbar | undefined) {
  const { set } = useContext(PageTopbarContext);

  useLayoutEffect(() => {
    set(topbar);
  }, [set, topbar]);

  useLayoutEffect(() => () => set(undefined), [set]);
}

/** The top bar's action slot; menus opened from it portal here to share its zoomed coordinates. */
export function usePageTopbarActionSlot() {
  return useContext(PageTopbarContext).actions;
}

/** Renders page actions at the end of the shell top bar. */
export function PageTopbarActions({ children }: { children: ReactNode }) {
  const { actions } = useContext(PageTopbarContext);

  return actions ? createPortal(children, actions) : null;
}
