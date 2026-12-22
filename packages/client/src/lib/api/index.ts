import type { StudyError } from '@study/server/api';

export { backendSpeech, connectBackend, useOpenElsewhere } from './backend.ts';
export { client, connectServerLink, createServerLink, currentServerLink, orpc } from './client.ts';
export type { ServerLink } from './client.ts';
export { toStudyError } from './errors.ts';
export {
  ApiProvider,
  linkQueryClient,
  useChangeStream,
  useChangeStreamStatus
} from './provider.tsx';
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
