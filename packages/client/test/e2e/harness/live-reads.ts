import type { ErrorKind } from '@study/server/api';
import type { Page, Route } from 'playwright';

/**
 * Withholds or fails named reads between the page and the real server; other requests pass unchanged.
 *
 * The real server answers reads faster than a capture can settle, so delaying a request is the
 * only deterministic way to observe a loading state. A withheld request is forwarded as sent once
 * released, and successful responses are never touched, so payloads always come from real data.
 */
export async function routeLiveReads(page: Page) {
  const rules = new Map<string, (route: Route) => void>();

  await page.route('**/rpc/**', (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(/^\/rpc\//, '');
    const rule = rules.get(procedure);

    if (rule) rule(route);
    else void route.fallback();
  });

  return {
    /** The request is refused as the server would for `kind` of error, until restored. */
    fail(name: `${string}.${string}`, kind: ErrorKind = 'internal') {
      const procedure = name.replace('.', '/');
      const message = 'Read failed';

      rules.set(
        procedure,
        (route) =>
          void route.fulfill({
            status: 500,
            json: {
              json: {
                defined: false,
                code: 'INTERNAL_SERVER_ERROR',
                status: 500,
                message,
                data: { kind, message, retryAfterMs: null }
              }
            }
          })
      );

      return { restore: () => void rules.delete(procedure) };
    },
    /**
     * The read, named `feature.procedure`, stays pending until released, which forwards its
     * request to the server. `skip` lets earlier reads through, such as a route loader that
     * supplies the initial title. `requested` settles once a request is actually withheld.
     */
    withhold(name: `${string}.${string}`, { skip = 0 }: { skip?: number } = {}) {
      const procedure = name.replace('.', '/');
      const requested = Promise.withResolvers<void>();
      const held: Route[] = [];
      let remaining = skip;

      rules.set(procedure, (route) => {
        if (remaining > 0) {
          remaining--;
          void route.fallback();

          return;
        }

        held.push(route);
        requested.resolve();
      });

      return {
        requested: requested.promise,
        release() {
          rules.delete(procedure);

          for (const route of held.splice(0)) void route.fallback();
        }
      };
    }
  };
}
