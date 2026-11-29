import { Schema } from 'effect';
import { RpcSerialization } from 'effect/rpc';
import type { Page } from 'playwright';

const request = Schema.Struct({ _tag: Schema.Literal('Request'), tag: Schema.String });

/**
 * Holds one live query's subscription at the page's RPC socket, so a journey can capture the
 * page while that query is still loading. Arm it before the page opens the socket.
 */
export async function holdLiveQuery(page: Page, tag: string) {
  const live = `${tag}.live`;
  const requested = Promise.withResolvers<void>();
  const held: (() => void)[] = [];
  let holding = true;

  await page.routeWebSocket(/\/rpc\/live$/, (socket) => {
    const server = socket.connectToServer();
    const frames = RpcSerialization.ndjson.makeUnsafe();

    socket.onMessage((message) => {
      const named = frames
        .decode(message)
        .some((frame) => Schema.is(request)(frame) && frame.tag === live);

      if (holding && named) {
        held.push(() => server.send(message));
        requested.resolve();

        return;
      }

      server.send(message);
    });
  });

  return {
    requested: requested.promise,
    release() {
      holding = false;

      for (const send of held.splice(0)) send();
    }
  };
}
