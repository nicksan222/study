/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep the shared contract browser-safe and in its per-feature layout.               │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ packages/contracts importing the server, persistence, NestJS or Bun, or reaching outside │
 * │ its own source by relative path. Feature folders hold only `<feature>.contract.ts`,     │
 * │ `dto/*.dto.ts` and `entities/*.entity.ts`, with `*.spec.ts` beside them.                 │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   packages/contracts/src/notes/dto/create-note.dto.ts                                    │
 * │   import { z } from 'zod';                                                               │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   packages/contracts/src/notes/schemas.ts                                                │
 * │   import { NotesService } from '@study/server';                                          │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { featureOf, kebab, moduleSources, pathBelow, resolveRelative } from '../application-layout.ts';

const forbidden = /^(?:@study\/(?:server|db)|drizzle-orm|@nestjs\/[^/]+|bun|#server)(?:\/|$)/;
const shared = new RegExp(`^${kebab}\\.ts$`);

function layoutFile(path: string): boolean {
  if (shared.test(path)) return true;

  const feature = featureOf(path);

  if (feature === undefined) return false;

  return new RegExp(
    `^${feature}/(?:${feature}\\.contract|dto/${kebab}\\.dto|entities/${kebab}\\.entity)\\.ts$`
  ).test(path);
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/contracts/src/');

    if (path === null) return {};

    return {
      Program(node: any) {
        if (!layoutFile(path.replace(/\.spec\.ts$/, '.ts')))
          context.report({
            node,
            message:
              'Contract files are <feature>/<feature>.contract.ts, <feature>/dto/*.dto.ts or ' +
              '<feature>/entities/*.entity.ts; shared modules sit at the package root.'
          });
      },
      ...moduleSources((node, source) => {
        if (forbidden.test(source))
          context.report({
            node,
            message: 'Contracts stay browser-safe and import nothing from the server side.'
          });
        else if (source.startsWith('.') && resolveRelative(path, source).startsWith('..'))
          context.report({
            node,
            message: 'Contracts import only their own modules and browser-safe packages.'
          });
      })
    };
  }
});
