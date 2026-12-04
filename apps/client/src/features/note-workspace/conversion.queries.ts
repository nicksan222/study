import { canConvertMessage } from '@study/contracts';
import type { VersionId, ChatMessage } from '@study/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useWorkspacePreferences } from '#client/lib/study-client/workspace-preferences.queries.ts';

/** Discovers eligible methods and retains immutable request variables for transport retries. */
export function useMessageConversion(message: ChatMessage, versionId: VersionId) {
  const readiness = useAiReadiness('tiny');
  const strategies = useQuery(orpc.sources.conversionStrategies.queryOptions({ input: {} }));
  const preferences = useWorkspacePreferences();
  const strategy = strategies.data?.find(
    (strategy) => strategy.id === preferences.textConversionStrategy
  );
  const available = !!strategy && canConvertMessage(message, versionId, strategy.supportedInputs);
  const mutation = useMutation(orpc.notes.convertMessage.mutationOptions());

  return {
    available,
    readiness,
    mutation,
    convert: () => {
      if (readiness !== 'ready') return;

      mutation.mutate({
        messageId: message.id,
        expectedActiveVersionId: versionId,
        strategyId: preferences.textConversionStrategy
      });
    },
    retry:
      readiness === 'ready'
        ? () => {
            if (mutation.variables) mutation.mutate(mutation.variables);
          }
        : undefined,
    blocked: message.versions.some(
      (version) => version.status === 'pending' || version.status === 'writing'
    )
  };
}
