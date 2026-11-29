import { createContext, useContext, useState } from 'react';

type NewSubjectDialog = { readonly open: boolean; readonly setOpen: (open: boolean) => void };

/** The application shell owns one subject creation dialog that pages can open. */
export const NewSubjectContext = createContext<NewSubjectDialog | null>(null);

export function useNewSubjectState() {
  const [open, setOpen] = useState(false);

  return { open, setOpen };
}

/** Uses the shell's dialog when one is mounted, otherwise a dialog owned by the caller. */
export function useNewSubjectDialog() {
  const shared = useContext(NewSubjectContext);
  const local = useNewSubjectState();

  return shared ?? local;
}
