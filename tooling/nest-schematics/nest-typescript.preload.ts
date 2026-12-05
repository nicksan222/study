//! Preload for `bun --bun nest g`. The Nest schematics read the TypeScript 6 compiler API while
//! the workspace compiler is TypeScript 7, and the schematics CLI treats this repository's
//! collection, referenced by a relative path, as a dry-run debug collection.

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
