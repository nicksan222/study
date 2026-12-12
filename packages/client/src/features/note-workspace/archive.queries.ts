import type { NoteId, NoteArchiveTarget } from '@study/server/api';
import { toastManager } from '@study/ui';
import { useMutation } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { localFamily, useLocalCell } from '#client/lib/local-state.ts';

const pendingArchive = localFamily((_key: string): boolean => false);

/** Committed membership changes update every mounted reader through server revisions. */
export function useItemArchive(noteId: NoteId, target: NoteArchiveTarget) {
  const { t } = useI18n();
  const mutation = useMutation(orpc.notes.setItemArchived.mutationOptions());
  const cell = pendingArchive(`${noteId}:${target.kind}:${target.id}`);
  const pending = useLocalCell(cell);

  return {
    pending,
    error: mutation.error,
    change: (archived: boolean) => {
      if (cell.get()) return;

      cell.set(true);
      mutation.mutate(
        { noteId, target, archived },
        {
          onError: () =>
            toastManager.add({
              title: t('NoteActionErrorTitle'),
              description: t('NoteRequestError'),
              type: 'error'
            }),
          onSettled: () => cell.set(false)
        }
      );
    }
  };
}
