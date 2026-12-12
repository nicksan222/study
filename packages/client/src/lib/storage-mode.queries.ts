import { useMutation, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { hostCapabilities, requestPersistentStorage } from '#client/lib/host.ts';

/** The saved library location; only builds that keep the library in the browser read it. */
export function useStorageMode() {
  return useQuery(
    orpc.settings.storageSettings.queryOptions({
      input: {},
      enabled: hostCapabilities().storageChoice
    })
  );
}

/** First-run library location: asked once in the browser build, settled everywhere else. */
export function useStorageChoice() {
  const enabled = hostCapabilities().storageChoice;
  const storage = useStorageMode();
  const save = useMutation(orpc.settings.saveStorageSettings.mutationOptions());
  const mode = save.isSuccess ? 'local' : storage.data?.mode;

  return {
    ask: enabled && mode === null,
    chosen: !enabled || Boolean(mode),
    pending: save.isPending,
    failed: save.isError,
    chooseLocal: () => {
      requestPersistentStorage();
      save.mutate({ mode: 'local' });
    }
  };
}

export type StorageChoiceModel = ReturnType<typeof useStorageChoice>;
