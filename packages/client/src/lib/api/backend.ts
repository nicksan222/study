import { DynamicLink } from '@orpc/client';
import { createStudyPortLink } from '@study/server/api';

import { configureRpcTransport, createServerLink } from './client.ts';
import type { ServerLink, ServerOrigin } from './client.ts';
import { toStudyError } from './errors.ts';

/** Where the Study server runs, as the client reaches it. */
export interface Backend {
  /** The route every client call takes to that server. */
  readonly link: ServerLink;
}

/** A Study server reached over HTTP at `origin`. */
export function remote(origin: ServerOrigin): Backend {
  return { link: createServerLink({ url: origin }) };
}

/**
 * A Study server the app runs itself, such as in a Web Worker, reached over its message port.
 * `start` runs on the first call; a `MessagePort` must already be started.
 */
export function worker(start: () => Worker | MessagePort): Backend {
  let link: ServerLink | undefined;

  return { link: new DynamicLink(() => (link ??= createStudyPortLink(start(), toStudyError))) };
}

/** Route every client call to `backend`; the returned function disconnects it. */
export function connectBackend(backend: Backend): () => void {
  return configureRpcTransport(backend.link);
}
