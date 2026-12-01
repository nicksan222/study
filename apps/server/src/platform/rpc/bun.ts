/** @file Serves native Effect RPC with NDJSON serialization on a loopback Bun HTTP listener. The returned Effect scope owns the server and active requests, with allowed-origin checks applied before dispatch. */

import { BunHttpServer } from '@effect/platform-bun';
import { Context, Effect, Layer } from 'effect';
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { NetAddress } from 'effect/net';
import { RpcServer, RpcSerialization } from 'effect/rpc';
import type { Rpc, RpcGroup } from 'effect/rpc';

const desktopOrigins = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:5173'
] as const;

/** The listener and every active request belong to the caller's Effect scope. */
export function serveRpc<R extends Rpc.Any, E>(options: {
  group: RpcGroup.RpcGroup<R>;
  handlers: Layer.Layer<Rpc.ToHandler<R> | Rpc.Middleware<R> | Rpc.ServicesServer<R>, E>;
  allowedOrigins?: readonly string[];
  port?: number;
  routes?: Layer.Layer<never, never, HttpRouter.HttpRouter>;
}) {
  const allowedOrigins = options.allowedOrigins ?? desktopOrigins;
  const origins = new Set(allowedOrigins);
  const policy = HttpRouter.middleware((request) =>
    Effect.gen(function* () {
      const incoming = yield* HttpServerRequest.HttpServerRequest;
      const origin = incoming.headers.origin;

      if (origin && !origins.has(origin)) return HttpServerResponse.empty({ status: 403 });

      return yield* request;
    })
  );
  const rpc = Layer.merge(
    RpcServer.layerHttp({ group: options.group, path: '/rpc', protocol: 'http' }),
    RpcServer.layerHttp({ group: options.group, path: '/rpc/live', protocol: 'websocket' })
  ).pipe(
    Layer.provide(options.handlers),
    Layer.provide(RpcSerialization.layerNdjson),
    Layer.merge(HttpRouter.cors({ allowedOrigins }))
  );
  const routes = Layer.merge(rpc, options.routes ?? Layer.empty).pipe(
    Layer.provide(policy.layer)
  );
  const server = HttpRouter.serve(routes, { disableLogger: true, disableListenLog: true }).pipe(
    Layer.provideMerge(
      BunHttpServer.layer({
        hostname: '127.0.0.1',
        port: options.port ?? 0,
        gracefulShutdownTimeout: '2 seconds'
      })
    )
  );

  return Effect.gen(function* () {
    const services = yield* Layer.build(server);
    const http = Context.get(services, HttpServer.HttpServer);

    return { url: NetAddress.formatUrlUnsafe(http.address) };
  });
}
