import type { NoteId, NoteArchiveTarget } from '@study/contracts';
import { toastManager } from '@study/ui';

import { rpc } from '#client/lib/api/rpc.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { localFamily, useLocalCell } from './local-state';

const pendingArchive = localFamily((_key: string): boolean => false);

/** Committed membership changes update every mounted reader through server revisions. */
export function useItemArchive(noteId: NoteId, target: NoteArchiveTarget) {
  const { t } = useI18n();
  const mutation = rpc.notes.setItemArchived.useMutation();
  const cell = pendingArchive(`${noteId}:${target.kind}:${target.id}`);
  const pending = useLocalCell(cell);

  return {
    pending,
    error: mutation.error,
    change: (archived: boolean) => {
      if (cell.get()) return;

      cell.set(true);
      void mutation
        .mutate({ noteId, target, archived })
        .catch(() =>
          toastManager.add({
            title: t('NoteActionErrorTitle'),
            description: t('NoteRequestError'),
            type: 'error'
          })
        )
        .finally(() => cell.set(false));
    }
  };
}
