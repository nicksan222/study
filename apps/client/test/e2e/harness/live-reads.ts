import { RpcSerialization } from 'effect/rpc';
import type { Page } from 'playwright';

type Frame = { _tag?: string; tag?: string };

type Rule = (forward: () => void) => void;

/**
 * Withholds named live queries between the page and the real server; other frames pass unchanged.
 *
 * The real server answers reads faster than a capture can settle, so delaying its request frames
 * is the only deterministic way to observe a loading state. A withheld request is forwarded as
 * sent once released, and responses are never touched, so payloads always come from real data.
 */
export async function routeLiveReads(page: Page) {
  const rules = new Map<string, Rule>();
  const route = (frame: Frame, send: (frames: Frame[]) => void) => {
    const rule = frame._tag === 'Request' && frame.tag ? rules.get(frame.tag) : undefined;

    if (!rule) return [frame];

    rule(() => send([frame]));

    return [];
  };

  await page.routeWebSocket(/\/rpc\/live$/, (socket) => {
    const server = socket.connectToServer();
    const parser = RpcSerialization.ndjson.makeUnsafe();
    const send = (frames: Frame[]) => {
      const encoded = parser.encode(frames);

      // NDJSON frames are text; an empty batch encodes to nothing.
      if (typeof encoded === 'string') server.send(encoded);
    };

    socket.onMessage((message) => {
      send((parser.decode(message) as Frame[]).flatMap((frame) => route(frame, send)));
    });
  });

  return {
    /**
     * The query stays pending until released, which forwards its request to the server.
     * `requested` settles once the page has asked for it.
     */
    withhold(tag: string) {
      const live = `${tag}.live`;
      const requested = Promise.withResolvers<void>();
      const held: (() => void)[] = [];

      rules.set(live, (forward) => {
        held.push(forward);
        requested.resolve();
      });

      return {
        requested: requested.promise,
        release() {
          rules.delete(live);

          for (const forward of held.splice(0)) forward();
        }
      };
    }
  };
}
