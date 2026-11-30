import { RpcSerialization } from 'effect/rpc';
import type { Page } from 'playwright';

type Frame = { _tag?: string; tag?: string; payload?: unknown };

type Rule = (frame: Frame, forward: () => void) => Frame | undefined;

/** Withholds or redirects named live queries between the page and the real server; other frames pass unchanged. */
export async function routeLiveReads(page: Page) {
  const rules = new Map<string, Rule>();
  const route = (frame: Frame, send: (frames: Frame[]) => void) => {
    const rule = frame._tag === 'Request' && frame.tag ? rules.get(frame.tag) : undefined;
    const next = rule ? rule(frame, () => send([frame])) : frame;

    return next ? [next] : [];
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

      rules.set(live, (_frame, forward) => {
        held.push(forward);
        requested.resolve();

        return undefined;
      });

      return {
        requested: requested.promise,
        release() {
          rules.delete(live);

          for (const forward of held.splice(0)) forward();
        }
      };
    },
    /** The server answers the query for a different payload, such as a missing identity. */
    redirect(tag: string, payload: unknown) {
      rules.set(`${tag}.live`, (frame) => ({ ...frame, payload }));
    }
  };
}
