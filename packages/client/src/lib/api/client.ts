import { createORPCClient, DynamicLink } from '@orpc/client';
import type { ClientLink } from '@orpc/client';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { createStudyLink } from '@study/server/api';
import type { StudyClient } from '@study/server/api';

import { serverUrl } from '../host.ts';
import { deviceLocaleHint, startingLocale } from '../i18n.tsx';
import { toStudyError } from './errors.ts';
import { createWorkerLink } from './worker-link.ts';

/** A route from the client to a server: the Study server, or a fake one in tests. */
export type ServerLink = ClientLink<object>;

export interface ServerLinkOptions {
  /** Server origin; defaults to the browser origin or the desktop host's private server. */
  readonly url?: () => string | Promise<string>;
  readonly fetch?: (request: Request) => Promise<Response>;
}

/** HTTP link to the Study server; every failure rejects as `StudyError`. */
export function createServerLink(options: ServerLinkOptions = {}): ClientLink<object> {
  return createStudyLink({ ...options, url: options.url ?? serverUrl }, toStudyError);
}

/**
 * The configured link lives on `globalThis`, so every instance of this module (tests reload
 * modules between cases) routes through the same one.
 */
const slot: { active?: ClientLink<object> } =
  Reflect.get(globalThis, Symbol.for('study.api.link')) ?? {};

Reflect.set(globalThis, Symbol.for('study.api.link'), slot);

/**
 * Route every call through `link`, such as a test fake or a link to another server; the returned
 * function restores the link that was active before.
 */
export function configureRpcTransport(link: ClientLink<object>): () => void {
  const previous = slot.active;

  slot.active = link;

  return () => {
    if (slot.active === link) slot.active = previous;
  };
}

export function currentTransport(): ClientLink<object> {
  // A client built with `--mode worker` runs its server in the browser instead of over HTTP.
  slot.active ??=
    import.meta.env.MODE === 'worker'
      ? createWorkerLink(startingLocale(deviceLocaleHint(), navigator.languages))
      : createServerLink();

  return slot.active;
}

/** Typed contract client; calls go to the link configured when they start. */
export const client: StudyClient = createORPCClient(new DynamicLink(() => currentTransport()));

/** TanStack Query options for every procedure, keyed by `[path, { type, input }]`. */
export const orpc = createTanstackQueryUtils(client);
