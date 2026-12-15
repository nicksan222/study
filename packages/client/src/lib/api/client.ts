import { createORPCClient, DynamicLink } from '@orpc/client';
import type { ClientLink } from '@orpc/client';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { createStudyLink } from '@study/server/api';
import type { StudyClient } from '@study/server/api';

import { toStudyError } from './errors.ts';

/** A route from the client to a server: the Study server, or a fake one in tests. */
export type ServerLink = ClientLink<object>;

/** A server origin, or how to find it when the first call starts. */
export type ServerOrigin = string | (() => string | Promise<string>);

export interface ServerLinkOptions {
  readonly url: ServerOrigin;
  readonly fetch?: (request: Request) => Promise<Response>;
}

/** HTTP link to the Study server; every failure rejects as `StudyError`. */
export function createServerLink(options: ServerLinkOptions): ServerLink {
  return createStudyLink(options, toStudyError);
}

/**
 * The configured link lives on `globalThis`, so every instance of this module (tests reload
 * modules between cases) routes through the same one.
 */
const slot: { active?: ServerLink } = Reflect.get(globalThis, Symbol.for('study.api.link')) ?? {};

Reflect.set(globalThis, Symbol.for('study.api.link'), slot);

/**
 * Route every call through `link`, such as a test fake or a link to another server; the returned
 * function restores the link that was active before.
 */
export function connectServerLink(link: ServerLink): () => void {
  const previous = slot.active;

  slot.active = link;

  return () => {
    if (slot.active === link) slot.active = previous;
  };
}

/** The link calls take right now; throws until a backend is connected. */
export function currentServerLink(): ServerLink {
  if (!slot.active) throw new Error('No backend is connected; connect one before the first call.');

  return slot.active;
}

/** Typed contract client; calls go to the link configured when they start. */
export const client: StudyClient = createORPCClient(new DynamicLink(() => currentServerLink()));

/** TanStack Query options for every procedure, keyed by `[path, { type, input }]`. */
export const orpc = createTanstackQueryUtils(client);
