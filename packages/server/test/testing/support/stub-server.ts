import type { z } from 'zod';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** `:name` segments become params; a trailing `*` matches any remaining path. */
type Path = `/${string}`;

type ParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never;

type Params<P extends string> = { [Name in ParamNames<P>]: string };

/** One endpoint of a stubbed service: what it accepts and what it answers on the wire. */
export interface StubRoute {
  method: Method;
  path: Path;
  /** Parses the JSON request body into `requests(route)[n].body`. */
  request?: z.ZodType;
  /** Wire shape of a successful body; a string schema answers plain text. */
  response: z.ZodType;
  /** Wire shape of a failure body answered with `{ status, error }`. */
  error?: z.ZodType;
  /** Content type of the answers; defaults to JSON. */
  contentType?: string;
  /** Answer used whenever no one-shot reply is queued. */
  default?: StubReply<StubRoute>;
}

type Routes = Record<string, StubRoute>;

type ErrorReply<R extends StubRoute> = R['error'] extends z.ZodType
  ? { status: number; error: z.input<R['error']> }
  : never;

/** A typed answer, a raw response for malformed wire cases, or a handler that decides per request. */
export type StubReply<R extends StubRoute> =
  | { status?: number; body: z.input<R['response']> }
  | ErrorReply<R>
  | Response
  | ((request: StubRequest<R>) => StubAnswer<R> | Promise<StubAnswer<R>>);

type StubAnswer<R extends StubRoute> = Exclude<StubReply<R>, (...args: never[]) => unknown>;

export interface StubRequest<R extends StubRoute = StubRoute> {
  route: string;
  method: string;
  path: string;
  params: Params<R['path']>;
  search: URLSearchParams;
  headers: Headers;
  bytes: Uint8Array<ArrayBuffer>;
  text: string;
  body: R['request'] extends z.ZodType ? z.output<R['request']> : undefined;
}

export interface StubServer<T extends Routes> extends AsyncDisposable {
  readonly url: URL;
  /** Queues answers for the next requests to `route`, in order: "this time return this". */
  once<K extends keyof T & string>(route: K, ...replies: StubReply<T[K]>[]): this;
  /** Replaces the answer used for `route` once its queue is empty. */
  always<K extends keyof T & string>(route: K, reply: StubReply<T[K]>): this;
  /** Requests received by `route`, or by every route, in arrival order. */
  requests<K extends keyof T & string>(route: K): StubRequest<T[K]>[];
  requests(): StubRequest[];
  /** Requests that matched no route or found no answer; they received 501. */
  readonly unexpected: readonly StubRequest[];
}

export interface StubDefinition<T extends Routes> {
  readonly routes: T;
  /** Starts an isolated local server on 127.0.0.1; release it with `await using`. */
  start(): StubServer<T>;
}

function matcher(path: Path): RegExp {
  const pattern = path
    .split('/')
    .map((segment) =>
      segment === '*'
        ? '.*'
        : segment.startsWith(':')
          ? `(?<${segment.slice(1)}>[^/]+)`
          : segment.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')
    )
    .join('/');

  return new RegExp(`^${pattern}$`);
}

function parse(schema: z.ZodType, value: unknown, label: string): unknown {
  const result = schema.safeParse(value);

  if (!result.success)
    throw new TypeError(`${label}: ${result.error.message}`, { cause: result.error });

  return result.data;
}

/** Rejects a typed answer that its route's wire schema would not accept. */
function check(name: string, route: StubRoute, reply: StubReply<StubRoute>): void {
  if (typeof reply === 'function' || reply instanceof Response) return;

  if ('error' in reply) {
    if (!route.error) throw new TypeError(`Stub route ${name} declares no error schema`);

    parse(route.error, reply.error, `Stub route ${name} failure outside its schema`);
  } else parse(route.response, reply.body, `Stub route ${name} answer outside its schema`);
}

function respond(name: string, route: StubRoute, answer: StubAnswer<StubRoute>): Response {
  if (answer instanceof Response) return answer;

  check(name, route, answer);
  const failure = 'error' in answer;
  const value = failure ? answer.error : answer.body;
  const contentType = route.contentType ?? 'application/json';

  return new Response(contentType.includes('json') ? JSON.stringify(value) : String(value), {
    status: answer.status ?? (failure ? 500 : 200),
    headers: { 'content-type': contentType }
  });
}

/**
 * Declares a stubbed HTTP service as a plain route table. Each `*.stub.ts` file exports
 * exactly one definition; tests start it and script its answers.
 */
export function defineStub<const T extends Routes>(definition: { routes: T }): StubDefinition<T> {
  const routes = Object.entries(definition.routes).map(([name, route]) => ({
    name,
    route,
    pattern: matcher(route.path)
  }));

  return {
    routes: definition.routes,
    start() {
      const queues = new Map<string, StubReply<StubRoute>[]>();
      const fallbacks = new Map<string, StubReply<StubRoute>>();
      const received: StubRequest[] = [];
      const unexpected: StubRequest[] = [];

      for (const { name, route } of routes)
        if (route.default) {
          check(name, route, route.default);
          fallbacks.set(name, route.default);
        }

      // Bun clears the request once the handler returns, so everything is recorded inside it.
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(incoming) {
          const url = new URL(incoming.url);
          const bytes = await incoming.bytes();
          const text = new TextDecoder().decode(bytes);
          const match = routes
            .map((entry) => ({ entry, found: entry.pattern.exec(url.pathname) }))
            .find(({ entry, found }) => found && entry.route.method === incoming.method);
          const request: StubRequest = {
            route: match?.entry.name ?? '',
            method: incoming.method,
            path: url.pathname,
            params: { ...match?.found?.groups },
            search: url.searchParams,
            headers: new Headers(incoming.headers),
            bytes,
            text,
            body: undefined
          };

          if (match?.entry.route.request)
            request.body = parse(
              match.entry.route.request,
              JSON.parse(text),
              `Stub route ${match.entry.name} received an unexpected body`
            ) as never;

          const reply =
            match && (queues.get(match.entry.name)?.shift() ?? fallbacks.get(match.entry.name));

          if (!match || !reply) {
            unexpected.push(request);

            return new Response(`Unexpected ${incoming.method} ${url.pathname}`, { status: 501 });
          }

          received.push(request);
          const answer = typeof reply === 'function' ? await reply(request) : reply;

          return respond(match.entry.name, match.entry.route, answer);
        }
      });

      const stub: StubServer<T> = {
        url: server.url,
        unexpected,
        once(route, ...replies) {
          const queue = queues.get(route) ?? [];

          for (const reply of replies) check(route, definition.routes[route]!, reply as never);

          queue.push(...(replies as StubReply<StubRoute>[]));
          queues.set(route, queue);

          return stub;
        },
        always(route, reply) {
          check(route, definition.routes[route]!, reply as never);
          fallbacks.set(route, reply as StubReply<StubRoute>);

          return stub;
        },
        requests(route?: string) {
          return (
            route === undefined
              ? [...received]
              : received.filter((request) => request.route === route)
          ) as never;
        },
        async [Symbol.asyncDispose]() {
          await server.stop(true);
        }
      };

      return stub;
    }
  };
}
