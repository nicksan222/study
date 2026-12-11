import { installDesktopUpdate } from './host.ts';
import { localCell, useLocalCell } from './local-state.ts';
import { useNativeAction } from './native-task.ts';

const installing = localCell(false);

/** A shared native installation fence prevents duplicate explicit downloads across mounted controls. */
export function useDesktopInstallation() {
  const pending = useLocalCell(installing);
  const action = useNativeAction(async (version: string) => {
    if (installing.get()) return;

    installing.set(true);

    try {
      await installDesktopUpdate(version);
    } finally {
      installing.set(false);
    }
  });

  return { ...action, isPending: pending };
}
