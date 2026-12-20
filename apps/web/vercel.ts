import { optionalEnvironment } from '@study/env';
import type { Plugin } from 'vite-plus';

/**
 * Loads the consent banner from `insights.ts`, which starts Vercel Web Analytics and Speed Insights
 * once the visitor allows them, in a build that Vercel runs.
 * Their scripts and endpoints exist only on a Vercel deployment, so GitHub Pages builds, local
 * builds and the dev server leave them out.
 */
export function vercelInsights(): Plugin {
  const entry = Bun.fileURLToPath(new URL('insights.ts', import.meta.url));

  return {
    name: 'study:vercel-insights',
    apply: (_, { command }) => command === 'build' && optionalEnvironment('VERCEL') === '1',
    // Before Vite bundles the page's scripts, so the entry is bundled with them.
    transformIndexHtml: {
      order: 'pre',
      handler: () => [{ tag: 'script', attrs: { type: 'module', src: entry }, injectTo: 'head' }]
    }
  };
}
