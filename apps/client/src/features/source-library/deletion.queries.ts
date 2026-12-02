import type { Source } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { useState } from 'react';

import { usePromiseMutation } from '#client/lib/study-client/promise-mutation.ts';
import { deleteSourceRecovering } from '#client/lib/study-client/source-deletion.ts';

export function useSourceDeletion(source: Source, onDeleted: () => void) {
  const [open, setOpen] = useState(false);
  const preview = rpc.sources.previewDeletion.useQuery({ id: source.id }, { enabled: open });
  const remove = usePromiseMutation(async () => {
    await deleteSourceRecovering(source.id);
    setOpen(false);
    onDeleted();
  });

  function show() {
    remove.reset();
    setOpen(true);
  }

  return { open, setOpen, show, preview, remove };
}
