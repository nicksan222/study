import type { AppSettings } from '@study/server/api';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { client, orpc } from '#client/lib/api/index.ts';
import { appSettingsQueryOptions } from '#client/lib/app-settings.queries.ts';

type AppSettingsPatch = Partial<
  Pick<AppSettings, 'language' | 'appearance' | 'zoomPercent' | 'onboarded'>
>;

/**
 * Partial preference edits reread immediately so unrelated committed fields are preserved, and
 * stay pending until the settings read shows the save so controls never reconcile to a stale value.
 */
export function useAppSettingsPatch() {
  const queryClient = useQueryClient();
  const save = useMutation(orpc.settings.saveAppSettings.mutationOptions());
  const [busy, setBusy] = useState(0);
  const [failedRead, setFailedRead] = useState(false);
  const mutateAsync = async (patch: AppSettingsPatch) => {
    setBusy((count) => count + 1);
    setFailedRead(false);

    try {
      let current: AppSettings;

      try {
        current = await client.settings.appSettings({});
      } catch (error) {
        setFailedRead(true);

        throw error;
      }

      const result = await save.mutateAsync({ ...current, ...patch });

      await queryClient.refetchQueries({
        queryKey: appSettingsQueryOptions().queryKey
      });

      return result;
    } finally {
      setBusy((count) => count - 1);
    }
  };

  return {
    ...save,
    mutateAsync,
    isPending: busy > 0 || save.isPending,
    isError: failedRead || save.isError,
    reset: () => {
      setFailedRead(false);
      save.reset();
    }
  };
}
