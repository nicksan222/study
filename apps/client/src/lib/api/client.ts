import { createStudyClient } from '@study/contracts';
import type { StudyClient } from '@study/contracts';

import { LiveConnection } from './live.ts';
import type { LiveConnectionOptions, LiveListener } from './live.ts';
import { serverUrl } from './native.ts';

/** What the React facade needs from a server: one-shot calls and live query watches. */
export interface RpcTransport {
  call(
    path: readonly string[],
    input: unknown,
    options?: { readonly signal?: AbortSignal }
  ): Promise<unknown>;
  watch(path: readonly string[], input: unknown, listener: LiveListener): () => void;
}

type Procedure = (input: unknown, options?: { readonly signal?: AbortSignal }) => Promise<unknown>;

/** Resolves a dotted procedure path on the typed client; unknown paths are a programming error. */
export function procedureOf(client: StudyClient, path: readonly string[]): Procedure {
  let node: unknown = client;

  for (const segment of path) node = (node as Record<string, unknown>)[segment];

  if (typeof node !== 'function') throw new TypeError(`Unknown procedure ${path.join('.')}`);

  return node as Procedure;
}

export interface RpcTransportOptions extends Partial<LiveConnectionOptions> {
  readonly fetch?: typeof fetch;
}

/** One identity per server and security context; replace it when either changes. */
export function createRpcTransport(options: RpcTransportOptions = {}): RpcTransport {
  const url = options.url ?? serverUrl;
  const client = createStudyClient({ url, ...(options.fetch ? { fetch: options.fetch } : {}) });
  const live = new LiveConnection({ ...options, url });

  return {
    call: (path, input, callOptions) => procedureOf(client, path)(input, callOptions),
    watch: (path, input, listener) => live.watch(path, input, listener)
  };
}
