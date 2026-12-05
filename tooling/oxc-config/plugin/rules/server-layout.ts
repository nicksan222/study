/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep application server files where the NestJS layout puts them.                  │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Server files outside `core/` and the feature folders, feature files without their role  │
 * │ suffix, role files in the wrong folder and tests that are not `*.spec.ts` beside the     │
 * │ file under test or `test/*.e2e-spec.ts`.                                                 │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   apps/server/src/notes/notes.service.ts                                                 │
 * │   apps/server/src/notes/agents/title.agent.ts                                            │
 * │   apps/server/src/core/database/database.service.ts                                      │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   apps/server/src/notes/title.ts                                                         │
 * │   apps/server/src/notes/agents/title.ts                                                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { featureOf, kebab, pathBelow } from '../application-layout.ts';

const root = /^(?:main|bootstrap|app\.module)\.ts$/;

const core = new RegExp(
  `^core/(?:core\\.module\\.ts|${kebab}(?:/${kebab})*/${kebab}(?:\\.${kebab})?(?:\\.d)?\\.ts)$`
);

const tests = new RegExp(
  `^(?:${kebab}\\.e2e-spec|testing/(?:${kebab}/)*${kebab}(?:\\.(?:d|types))?)\\.ts$`
);

/** Role folders inside a feature and the suffix their files carry. */
const roleFolders = new RegExp(
  `^(?:agents/${kebab}\\.agent|tools/${kebab}\\.tool|workflows/${kebab}\\.workflow|` +
    `workflows/support/${kebab}|support/${kebab}|decoders/${kebab}\\.decoder|strategies/${kebab}\\.strategy|` +
    `codecs/${kebab}\\.codec|conversion/${kebab}\\.(?:registry|conversion))\\.ts$`
);

function featureFile(feature: string, rest: string): boolean {
  const own = new RegExp(`^${feature}\\.(?:module|controller|service|repository)\\.ts$`);
  const extra = new RegExp(`^${kebab}\\.(?:controller|service|repository)\\.ts$`);

  return own.test(rest) || extra.test(rest) || roleFolders.test(rest);
}

function sourceFile(path: string): boolean {
  if (root.test(path) || core.test(path)) return true;

  const feature = featureOf(path);

  return feature !== undefined && featureFile(feature, path.slice(feature.length + 1));
}

const message =
  'Place server files in core/ or a feature folder with their role suffix: ' +
  '<feature>.module.ts, *.controller|service|repository.ts, agents/*.agent.ts, tools/*.tool.ts, ' +
  'workflows/*.workflow.ts, decoders/*.decoder.ts or support/*.ts; tests are *.spec.ts beside their file.';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const source = pathBelow(context.filename, '/apps/server/src/');
    const test = pathBelow(context.filename, '/apps/server/test/');

    if (source === null && test === null) return {};

    return {
      Program(node: any) {
        const valid =
          source === null
            ? tests.test(test ?? '')
            : sourceFile(source.replace(/\.spec\.ts$/, '.ts'));

        if (!valid)
          context.report({
            node,
            message:
              source === null
                ? 'Server tests outside src are test/*.e2e-spec.ts files with helpers in test/testing.'
                : message
          });
      }
    };
  }
});
