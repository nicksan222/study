import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { client, orpc } from '#client/lib/api/index.ts';
import {
  useSettingsAutosave,
  validSettingsNumber,
  isPersistedNumberDraft
} from '#client/lib/settings-autosave.ts';

export function useStudySettings() {
  const query = useQuery(orpc.settings.reviewSettings.queryOptions({ input: {} }));
  const [draftOverride, setDraft] = useState<string>();
  const draft = draftOverride ?? String(query.data?.newCardsPerDay ?? '');
  const mutation = useMutation(orpc.settings.saveReviewSettings.mutationOptions());

  const autosave = useSettingsAutosave(
    () => client.settings.reviewSettings({}),
    mutation.mutateAsync
  );

  const valid = validSettingsNumber(draft, 0, 10000);

  if (
    !autosave.pending &&
    !autosave.error &&
    isPersistedNumberDraft(draftOverride, query.data?.newCardsPerDay)
  )
    setDraft(undefined);

  return {
    data: query.data,
    draft,
    setDraft: (value: string) => {
      setDraft(value);
      const next = Number(value);

      if (validSettingsNumber(value, 0, 10000)) autosave.update({ newCardsPerDay: next });
    },
    valid,
    loading: query.isPending,
    pending: autosave.pending,
    error: query.isError || autosave.error,
    retry: () => {
      autosave.retry();
      void query.refetch();
    }
  };
}
