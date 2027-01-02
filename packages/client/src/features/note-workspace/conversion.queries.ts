import { canConvertMessage } from '@study/server/api';
import type { VersionId, ChatMessage } from '@study/server/api';
import { useMutation, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useModelRequest } from '#client/lib/model-request.ts';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

/** Discovers eligible methods and retains immutable request variables for transport retries. */
export function useMessageConversion(message: ChatMessage, versionId: VersionId) {
  const model = useModelRequest('tiny');
  const strategies = useQuery(orpc.sources.conversionStrategies.queryOptions({ input: {} }));
  const preferences = useWorkspacePreferences();
  const strategy = strategies.data?.find(
    (strategy) => strategy.id === preferences.textConversionStrategy
  );
  const available = !!strategy && canConvertMessage(message, versionId, strategy.supportedInputs);
  const mutation = useMutation(orpc.notes.convertMessage.mutationOptions());

  return {
    available,
    mutation,
    request: model.request(() =>
      mutation.mutate({
        messageId: message.id,
        expectedActiveVersionId: versionId,
        strategyId: preferences.textConversionStrategy
      })
    ),
    retry:
      model.readiness === 'ready'
        ? () => {
            if (mutation.variables) mutation.mutate(mutation.variables);
          }
        : undefined,
    blocked: message.versions.some(
      (version) => version.status === 'pending' || version.status === 'writing'
    )
  };
}
