import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

const MaterialAside = createContext<HTMLElement | null | undefined>(undefined);

export const MaterialAsideProvider = MaterialAside.Provider;

/** Material controls join the reader's side card when one is mounted. */
export function InMaterialAside({ children }: { children: ReactNode }) {
  const aside = useContext(MaterialAside);

  if (aside === undefined) return children;

  return aside ? createPortal(children, aside) : null;
}
