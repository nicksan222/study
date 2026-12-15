import { configureRpcTransport, createServerLink } from './client.ts';
import type { ServerLink, ServerOrigin } from './client.ts';

/** Where the Study server runs, as the client reaches it. */
export interface Backend {
  /** The route every client call takes to that server. */
  readonly link: ServerLink;
}

/** A Study server reached over HTTP at `origin`. */
export function remote(origin: ServerOrigin): Backend {
  return { link: createServerLink({ url: origin }) };
}

/** Route every client call to `backend`; the returned function disconnects it. */
export function connectBackend(backend: Backend): () => void {
  return configureRpcTransport(backend.link);
}
