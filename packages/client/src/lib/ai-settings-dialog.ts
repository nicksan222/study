import { useSyncExternalStore } from 'react';

/**
 * Whether the AI models settings are open over the current page. Navigating to them would
 * abandon an exam, close a half-filled dialog and lose the page to return to. The shell
 * renders the dialog, so it also outlives the notice that opened it.
 */
let open = false;

const listeners = new Set<() => void>();

function set(next: boolean) {
  open = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export const openAiSettings = () => set(true);

export const closeAiSettings = () => set(false);

export const useAiSettingsOpen = () => useSyncExternalStore(subscribe, () => open);
