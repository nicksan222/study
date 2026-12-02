import type { Source, SourceId } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { Option } from 'effect';
import { useState } from 'react';

import { usePromiseMutation } from '#client/lib/study-client/promise-mutation.ts';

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

async function deleteSourceRecovering(id: SourceId) {
  try {
    await rpc.sources.delete.call({ id });
  } catch (error) {
    // A lost response can be recovered through the source's durable absence.
    let absent = false;

    try {
      absent = Option.isNone(await rpc.sources.find.read({ id }));
    } catch {
      /* Keep the original failure when availability cannot be checked. */
    }

    if (!absent) throw error;
  }
}
