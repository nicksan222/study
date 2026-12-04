import type { StudyError } from '@study/contracts';

export {
  client,
  configureRpcTransport,
  createServerLink,
  currentTransport,
  orpc
} from './client.ts';
export type { ServerLinkOptions, StudyClient } from './client.ts';
export { toStudyError } from './errors.ts';
export { serverUrl } from './native.ts';
export {
  ApiProvider,
  linkQueryClient,
  useChangeStream,
  useChangeStreamStatus
} from './provider.tsx';
export type { ChangeStreamStatus } from './provider.tsx';
export {
  createQueryClient,
  externalRefreshMs,
  hashQueryKey,
  invalidateChange,
  policyOfKey,
  queryClient
} from './query-client.ts';

// The server link rejects every failure as `StudyError`, so queries and calls expose that type.
declare module '@tanstack/react-query' {
  interface Register {
    defaultError: StudyError;
  }
}

declare module '@orpc/shared' {
  interface Registry {
    throwableError: StudyError;
  }
}
