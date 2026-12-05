//! The server bunfig preloads this adapter for Nest CLI and its Angular DevKit subprocess.
//! Nest uses the TypeScript 6 compiler API and Angular DevKit defaults local collections to debug.

import { plugin } from 'bun';

if (process.argv[1]?.endsWith('/schematics-cli/bin/schematics.js')) {
  const compiler = Bun.fileURLToPath(
    new URL(
      '../../node_modules/@nestjs/cli/node_modules/typescript/lib/typescript.js',
      import.meta.url
    )
  );

  plugin({
    name: 'nest-typescript',
    setup(build) {
      build.onLoad({ filter: /node_modules\/typescript\/lib\/version\.cjs$/ }, () => ({
        exports: require(compiler),
        loader: 'object'
      }));
    }
  });

  if (!process.argv.some((argument) => argument.startsWith('--debug')))
    process.argv.push('--debug=false');
}
