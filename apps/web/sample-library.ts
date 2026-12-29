import { optionalEnvironment } from '@study/env';
import type { Plugin } from 'vite-plus';

const library = 'study:sample-library';

const statements = `${library}/statements`;

/**
 * Resolves `study:sample-library` for the server's worker. In a Vercel preview build it loads the
 * statements of `bun run seed`, recorded now, from a chunk of their own, so a reviewer's new
 * library opens with the sample coursework. Every other build gets `undefined` and no statements.
 */
export function sampleLibrary(): Plugin {
  const modules: Plugin = {
    name: 'study:sample-library',
    resolveId: (id) => (id === library || id === statements ? `\0${id}` : undefined),
    load: async (id) => {
      if (id === `\0${library}`) return `export default ${loader()};`;

      if (id !== `\0${statements}`) return;

      const { seedStatements } = await import('@study/tooling/seed/statements');

      return `export default ${JSON.stringify(await seedStatements())};`;
    }
  };

  // Vite bundles workers with their own plugins; the dev server uses the page's.
  return { ...modules, config: () => ({ worker: { plugins: () => [modules] } }) };
}

function loader(): string {
  return optionalEnvironment('VERCEL_ENV') === 'preview'
    ? `async () => (await import('${statements}')).default`
    : 'undefined';
}
