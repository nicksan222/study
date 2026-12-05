import { defaultWorkspacePreferences } from '@study/server/api';
import type { WorkspacePreferences } from '@study/server/api';
import { useMutation, useQuery } from '@tanstack/react-query';

import { client, orpc } from '#client/lib/api/index.ts';
import { useSettingsAutosave } from '#client/lib/settings-autosave.ts';

/** Product interaction defaults remain available while the authoritative preferences load. */
export function useWorkspacePreferences(): WorkspacePreferences {
  return (
    useQuery(orpc.settings.workspacePreferences.queryOptions({ input: {} })).data ??
    defaultWorkspacePreferences
  );
}

export function useWorkspacePreferenceControls() {
  const query = useQuery(orpc.settings.workspacePreferences.queryOptions({ input: {} }));
  const write = useMutation(orpc.settings.saveWorkspacePreferences.mutationOptions());
  const autosave = useSettingsAutosave(
    () => client.settings.workspacePreferences({}),
    write.mutateAsync,
    { inline: true }
  );

  return {
    query,
    mutation: {
      isPending: autosave.pending,
      error: autosave.error,
      failedFields: autosave.failedFields,
      reset: autosave.retry,
      mutate: autosave.update
    }
  };
}
