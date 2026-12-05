import type { Page, Route } from 'playwright';

/**
 * Withholds named reads between the page and the real server; other requests pass unchanged.
 *
 * The real server answers reads faster than a capture can settle, so delaying a request is the
 * only deterministic way to observe a loading state. A withheld request is forwarded as sent once
 * released, and responses are never touched, so payloads always come from real data.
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
    /**
     * The read, named `feature.procedure`, stays pending until released, which forwards its
     * request to the server. `requested` settles once the page has asked for it.
     */
    withhold(name: `${string}.${string}`) {
      const procedure = name.replace('.', '/');
      const requested = Promise.withResolvers<void>();
      const held: Route[] = [];

      rules.set(procedure, (route) => {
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
