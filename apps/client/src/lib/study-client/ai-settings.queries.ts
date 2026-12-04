import { rpc } from '#client/lib/api/rpc.ts';

/** Shares the same canonical live endpoints with account settings and model readiness. */
export function useAiConfiguration(configured = true) {
  const status = rpc.auth.status.useQuery({});
  const providers = rpc.auth.providers.useQuery({}, { enabled: configured });
  const settings = rpc.settings.llmSettings.useQuery({}, { enabled: configured });
  const queries = [status, providers, settings];

  return {
    status,
    data:
      status.data && providers.data && settings.data
        ? { status: status.data, providers: providers.data, settings: settings.data }
        : undefined,
    isPending: queries.some((query) => query.isPending),
    isError: queries.some((query) => query.isError),
    stale: queries.some((query) => query.stale),
    refetch: () => queries.forEach((query) => query.refetch())
  };
}

/** Aggregate presentation data inferred from the canonical account and preference reads. */
export type AiConfiguration = NonNullable<ReturnType<typeof useAiConfiguration>['data']>;
