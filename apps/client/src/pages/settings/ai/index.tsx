import { useMutation } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';

import { orpc } from '#client/lib/api/index.ts';

import { AiModelSettingsView, AiAccountSettingsView } from './ai.view';
import { useAiSettings } from './use-ai-settings';

export function AiModelSettings() {
  const model = useAiSettings();
  const request = useMutation(orpc.settings.refreshModelCatalog.mutationOptions());
  const refresh = () => {
    request.mutate({});
  };
  const onOpen = useEffectEvent(refresh);

  useEffect(() => {
    onOpen();
  }, []);

  return (
    <AiModelSettingsView
      model={model}
      refreshFailed={
        request.isError ||
        request.data?.apiAvailable === false ||
        request.data?.chatAvailable === false
      }
      refreshing={request.isPending}
      retryRefresh={() => {
        model.retryCatalog();
        refresh();
      }}
    />
  );
}

/** Shares the complete sign-in lifecycle without exposing model tuning during first run. */
export function AiAccountSettings({ showHeading = true }: { showHeading?: boolean }) {
  return <AiAccountSettingsView model={useAiSettings()} showHeading={showHeading} />;
}
