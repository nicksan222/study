import { DynamicLink } from '@orpc/client';
import { createStudyPortLink } from '@study/server/api';

import { connectServerLink, createServerLink } from './client.ts';
import type { ServerLink, ServerOrigin } from './client.ts';
import { toStudyError } from './errors.ts';

/** Where the Study server runs, as the client reaches it. */
export interface Backend {
  /** The route every client call takes to that server. */
  readonly link: ServerLink;
  /**
   * Who recognizes dictated speech: the server's installed model, or the browser's own
   * recognition when the server runs in a page without native speech support.
   */
  readonly speech: Speech;
  /**
   * Where a provider's sign-in redirect lands: at the server, which answers it over HTTP, or on
   * the app's callback page when the server runs in a page and cannot be reached.
   */
  readonly signInReturn: SignInReturn;
}

/** The engine dictation uses for the connected backend. */
export type Speech = 'server' | 'browser';

/** What receives the sign-in redirect for the connected backend. */
export type SignInReturn = 'server' | 'page';

let connectedSpeech: Speech = 'server';

let connectedSignInReturn: SignInReturn = 'server';

/** The speech engine of the connected backend. */
export function backendSpeech(): Speech {
  return connectedSpeech;
}

/** What receives the sign-in redirect for the connected backend. */
export function backendSignInReturn(): SignInReturn {
  return connectedSignInReturn;
}

/** A Study server reached over HTTP at `origin`. */
export function remote(origin: ServerOrigin): Backend {
  return { link: createServerLink({ url: origin }), speech: 'server', signInReturn: 'server' };
}

/**
 * A Study server the app runs itself, such as in a Web Worker, reached over its message port.
 * `start` runs on the first call; a `MessagePort` must already be started.
 */
export function worker(start: () => Worker | MessagePort): Backend {
  let link: ServerLink | undefined;

  return {
    link: new DynamicLink(() => (link ??= createStudyPortLink(start(), toStudyError))),
    speech: 'browser',
    signInReturn: 'page'
  };
}

/** Route every client call to `backend`; the returned function disconnects it. */
export function connectBackend(backend: Backend): () => void {
  const disconnect = connectServerLink(backend.link);

  connectedSpeech = backend.speech;
  connectedSignInReturn = backend.signInReturn;

  return () => {
    connectedSpeech = 'server';
    connectedSignInReturn = 'server';
    disconnect();
  };
}
