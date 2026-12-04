import { useSyncExternalStore } from 'react';

import { installDesktopUpdate } from './host.ts';
import { useNativeAction } from './native-task.ts';

let installing = false;

const listeners = new Set<() => void>();

function setInstalling(value: boolean) {
  installing = value;

  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

const readInstalling = () => installing;

/** A shared native installation fence prevents duplicate explicit downloads across mounted controls. */
export function useDesktopInstallation() {
  const pending = useSyncExternalStore(subscribe, readInstalling, readInstalling);
  const action = useNativeAction(async (version: string) => {
    if (installing) return;

    setInstalling(true);

    try {
      await installDesktopUpdate(version);
    } finally {
      setInstalling(false);
    }
  });

  return { ...action, isPending: pending };
}
