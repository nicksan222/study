/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep the shared contract browser-safe and in its per-feature layout.               │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ packages/contracts importing the server, persistence, NestJS or Bun, or reaching outside │
 * │ its own source by relative path. Feature folders hold `<feature>.contract.ts`, pure      │
 * │ kebab-case helpers, `dto/*.dto.ts` and `entities/*.entity.ts`, with `*.spec.ts` beside.  │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   packages/contracts/src/notes/dto/create-note.dto.ts                                    │
 * │   import { z } from 'zod';                                                               │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   packages/contracts/src/notes/dto/createNote.ts                                         │
 * │   import { NotesService } from '@study/server';                                          │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { featureOf, kebab, pathBelow, resolveRelative } from '../application-layout.ts';
import { moduleEdges } from '../architecture-imports.ts';

const forbidden = /^(?:@study\/(?:server|db)|drizzle-orm|@nestjs\/[^/]+|bun|#server)(?:\/|$)/;

const shared = new RegExp(`^(?:(?:ai|search)/)?${kebab}\\.ts$`);

function layoutFile(path: string): boolean {
  if (/^(?:ai|search)\//.test(path) || !path.includes('/')) return shared.test(path);

  const feature = featureOf(path);

  if (feature === undefined) return false;

  return new RegExp(
    `^${feature}/(?:${feature}\\.contract|${kebab}|dto/${kebab}\\.dto|entities/${kebab}\\.entity)\\.ts$`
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
              'Contract files are <feature>/<feature>.contract.ts, kebab-case helpers, ' +
              '<feature>/dto/*.dto.ts or <feature>/entities/*.entity.ts; shared modules sit at ' +
              'the package root or in ai/ and search/.'
          });
      },
      ...moduleEdges(context, (node, source) => {
        if (source === null) return;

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
