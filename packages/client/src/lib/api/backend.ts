import { DynamicLink } from '@orpc/client';
import { createStudyPortLink, readLibraryStatus } from '@study/server/api';

import { localCell, useLocalCell } from '../local-state.ts';
import type { LocalCell } from '../local-state.ts';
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
  /**
   * Whether the server is waiting for another tab to give up the library. Calls made meanwhile
   * are answered once it does. Absent when tabs share one server.
   */
  readonly openElsewhere?: LocalCell<boolean>;
}

/** The engine dictation uses for the connected backend. */
export type Speech = 'server' | 'browser';

/** What receives the sign-in redirect for the connected backend. */
export type SignInReturn = 'server' | 'page';

let connectedSpeech: Speech = 'server';

let connectedSignInReturn: SignInReturn = 'server';

const neverElsewhere = localCell(false);

let connectedOpenElsewhere: LocalCell<boolean> = neverElsewhere;

/** The speech engine of the connected backend. */
export function backendSpeech(): Speech {
  return connectedSpeech;
}

/** What receives the sign-in redirect for the connected backend. */
export function backendSignInReturn(): SignInReturn {
  return connectedSignInReturn;
}

/** Whether another tab holds the library the connected backend is waiting to open. */
export function useOpenElsewhere(): boolean {
  return useLocalCell(connectedOpenElsewhere);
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
  const openElsewhere = localCell(false);

  const connect = () => {
    const port = start();

    // Registered before the link, which would read every message as an answer to a call.
    port.addEventListener('message', (event) => {
      const status = readLibraryStatus((event as MessageEvent).data);

      if (!status) return;

      event.stopImmediatePropagation();
      openElsewhere.set(status === 'waiting');
    });

    return createStudyPortLink(port, toStudyError);
  };

  return {
    link: new DynamicLink(() => (link ??= connect())),
    speech: 'browser',
    signInReturn: 'page',
    openElsewhere
  };
}

/** Route every client call to `backend`; the returned function disconnects it. */
export function connectBackend(backend: Backend): () => void {
  const disconnect = connectServerLink(backend.link);

  connectedSpeech = backend.speech;
  connectedSignInReturn = backend.signInReturn;
  connectedOpenElsewhere = backend.openElsewhere ?? neverElsewhere;

  return () => {
    connectedSpeech = 'server';
    connectedSignInReturn = 'server';
    connectedOpenElsewhere = neverElsewhere;
    disconnect();
  };
}
