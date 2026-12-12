import { JSDOM } from 'jsdom';

/**
 * A DOM for React tests that also boot the server: modules are transformed for the server so
 * Bun's own imports resolve, and Bun's fetch and WebSocket stay in place of jsdom's.
 */
export default {
  name: 'server-dom',
  viteEnvironment: 'ssr',
  setup(global: Record<string, unknown>) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      url: 'http://localhost:3000',
      pretendToBeVisual: true
    });
    const added = Object.getOwnPropertyNames(dom.window).filter(
      (key) => key !== 'window' && !key.startsWith('_') && !(key in global)
    );

    const overrides = new Map<string, unknown>();

    for (const key of added)
      Object.defineProperty(global, key, {
        configurable: true,
        get: () =>
          overrides.has(key) ? overrides.get(key) : dom.window[key as keyof typeof dom.window],
        set: (value: unknown) => {
          overrides.set(key, value);
        }
      });

    Object.defineProperty(global, 'window', { configurable: true, value: global });

    return {
      teardown() {
        for (const key of [...added, 'window']) delete global[key];

        dom.window.close();
      }
    };
  }
};
