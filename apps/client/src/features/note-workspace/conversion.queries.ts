import { useQuery } from '@tanstack/react-query';
import { canConvertMessage } from '@study/contracts';
import type { VersionId, ConvertMessageInput, ChatMessage } from '@study/contracts';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useWorkspacePreferences } from '#client/lib/study-client/workspace-preferences.queries.ts';

import { usePromiseAction } from './promise-action';

/** Discovers eligible methods and retains immutable request variables for transport retries. */
export function useMessageConversion(message: ChatMessage, versionId: VersionId) {
  const readiness = useAiReadiness('tiny');
  const strategies = useQuery(orpc.sources.conversionStrategies.queryOptions({ input: {} }));
  const preferences = useWorkspacePreferences();
  const strategy = strategies.data?.find(
    (strategy) => strategy.id === preferences.textConversionStrategy
  );
  const available = !!strategy && canConvertMessage(message, versionId, strategy.supportedInputs);
  const mutation = usePromiseAction((input: ConvertMessageInput) =>
    orpc.notes.convertMessage.call(input)
  );

  return {
    available,
    readiness,
    mutation,
    convert: () => {
      if (readiness !== 'ready') return;

      void mutation
        .mutate({
          messageId: message.id,
          expectedActiveVersionId: versionId,
          strategyId: preferences.textConversionStrategy
        })
        .catch(() => {});
    },
    retry:
      readiness === 'ready'
        ? () => {
            if (mutation.variables) void mutation.mutate(mutation.variables).catch(() => {});
          }
        : undefined,
    blocked: message.versions.some(
      (version) => version.status === 'pending' || version.status === 'writing'
    )
  };
}
