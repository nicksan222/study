import type { UserConfig } from 'vite-plus';

import { upstreamSkillPatterns } from './upstream-skills.ts';

type FmtConfig = NonNullable<UserConfig['fmt']>;

export const fmt = {
  endOfLine: 'lf',
  sortPackageJson: {},
  printWidth: 100,
  singleQuote: true,
  trailingComma: 'none',
  sortImports: { newlinesBetween: true, partitionByNewline: false },
  ignorePatterns: [
    ...upstreamSkillPatterns,
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    '**/.astro/**',
    '**/generated/**',
    '**/routeTree.gen.ts',
    'packages/server/drizzle/**',
    // Bundled source bytes are imported as data, including code examples.
    'tooling/scripts/seed/fixtures/files/**',
    'target/**'
  ]
} satisfies FmtConfig;
