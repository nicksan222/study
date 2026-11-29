import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

const TopbarActions = createContext<{
  slot: HTMLElement | null;
  setSlot: (slot: HTMLElement | null) => void;
}>({ slot: null, setSlot: () => {} });

/** Connects the shell's top bar with the page that fills it. */
export function TopbarActionsScope({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  return <TopbarActions value={{ slot, setSlot }}>{children}</TopbarActions>;
}

/** The ref the top bar gives the element that holds page commands. */
export function useTopbarActionsSlot() {
  return useContext(TopbarActions).setSlot;
}

/** Page commands that belong in the shell's top bar, beside the sidebar toggle. */
export function InTopbarActions({ children }: { children: ReactNode }) {
  const { slot } = useContext(TopbarActions);

  return slot ? createPortal(children, slot) : null;
}
