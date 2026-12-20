import type { SourceId } from '@study/server/api';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';

/** `id` is absent while the material is still loading; nothing can be deleted until it arrives. */
export function useSourceDeletion(id: SourceId | undefined, onDeleted: () => void) {
  const [open, setOpen] = useState(false);
  const preview = useQuery(
    orpc.sources.previewDeletion.queryOptions({ input: open && id ? { id } : skipToken })
  );
  const remove = useMutation({
    mutationFn: async () => {
      if (!id) return;

      await deleteSourceRecovering(id);
      setOpen(false);
      onDeleted();
    }
  });

  function show() {
    remove.reset();
    setOpen(true);
  }

  return { open, setOpen, show, preview, remove };
}

async function deleteSourceRecovering(id: SourceId) {
  try {
    await orpc.sources.delete.call({ id });
  } catch (error) {
    // A lost response can be recovered through the source's durable absence.
    let absent = false;

    try {
      absent = (await orpc.sources.find.call({ id })) === null;
    } catch {
      /* Keep the original failure when availability cannot be checked. */
    }

    if (!absent) throw error;
  }
}
