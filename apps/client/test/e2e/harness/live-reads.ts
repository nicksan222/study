import { RpcSerialization } from 'effect/rpc';
import type { Page } from 'playwright';

type Frame = { _tag?: string; tag?: string; payload?: unknown };

/** Withholds or redirects named live queries between the page and the real server; other frames pass unchanged. */
export async function routeLiveReads(page: Page) {
  const rules = new Map<string, (frame: Frame) => Frame | undefined>();

  await page.routeWebSocket(/\/rpc\/live$/, (socket) => {
    const server = socket.connectToServer();
    const parser = RpcSerialization.ndjson.makeUnsafe();

    socket.onMessage((message) => {
      const forwarded = (parser.decode(message) as Frame[]).flatMap((frame) => {
        const rule = frame._tag === 'Request' && frame.tag ? rules.get(frame.tag) : undefined;
        const next = rule ? rule(frame) : frame;

        return next ? [next] : [];
      });
      const encoded = parser.encode(forwarded);

      // NDJSON frames are text; an empty batch encodes to nothing.
      if (typeof encoded === 'string') server.send(encoded);
    });
  });

  return {
    /** The query stays pending: the server never sees its request. */
    withhold(tag: string) {
      rules.set(`${tag}.live`, () => undefined);
    },
    /** The server answers the query for a different payload, such as a missing identity. */
    redirect(tag: string, payload: unknown) {
      rules.set(`${tag}.live`, (frame) => ({ ...frame, payload }));
    }
  };
}
