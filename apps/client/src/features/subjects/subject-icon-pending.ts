import type { ProjectId } from '@study/server/api';

import {
  localCell,
  localFamily,
  useLocalCell
} from '#client/features/note-workspace/local-state.ts';

const subjectIconPending = localFamily((_id: ProjectId) => false);

const idle = localCell(false);

export function useSubjectIconPending(id?: ProjectId) {
  return useLocalCell(id === undefined ? idle : subjectIconPending(id));
}

export function useSubjectIconFence(id: ProjectId) {
  const cell = subjectIconPending(id);

  return {
    acquire: () => {
      if (cell.get()) return false;

      cell.set(true);

      return true;
    },
    release: () => cell.set(false)
  };
}
