import { useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

/** Shares the same canonical live endpoints with account settings and model readiness. */
export function useAiConfiguration(configured = true) {
  const status = useQuery(orpc.auth.status.queryOptions({ input: {} }));
  const providers = useQuery(orpc.auth.providers.queryOptions({ input: {}, enabled: configured }));
  const settings = useQuery(
    orpc.settings.llmSettings.queryOptions({ input: {}, enabled: configured })
  );
  const queries = [status, providers, settings];

  return {
    status,
    data:
      status.data && providers.data && settings.data
        ? { status: status.data, providers: providers.data, settings: settings.data }
        : undefined,
    isPending: queries.some((query) => query.isPending),
    isError: queries.some((query) => query.isError),
    refetch: () => queries.forEach((query) => query.refetch())
  };
}

/** Aggregate presentation data inferred from the canonical account and preference reads. */
export type AiConfiguration = NonNullable<ReturnType<typeof useAiConfiguration>['data']>;
