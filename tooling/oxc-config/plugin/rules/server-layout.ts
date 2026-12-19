/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep application server files where the NestJS layout puts them.                   │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Server files outside `core/` and the feature folders, feature files without their role   │
 * │ suffix, misplaced role files and RPC suites outside their controller folder.             │
 * │ The bootstrap suite exercises the complete application in test/app.spec.ts.          │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   packages/server/src/notes/notes.service.ts                                                 │
 * │   packages/server/src/notes/agents/title.agent.ts                                            │
 * │   packages/server/src/core/database/database.service.ts                                      │
 * │   packages/server/src/sources/decoders/bun/zip.decoder.ts                                    │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   packages/server/src/notes/title.ts                                                         │
 * │   packages/server/src/notes/agents/title.ts                                                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import {
  featureOf,
  hostEntry,
  kebab,
  pathBelow,
  publicServerApi,
  withoutHostDirectory
} from '../application-layout.ts';

const root = /^(?:main|bootstrap|port|bun\.module|web\.module|app\.module)\.ts$/;

const core = new RegExp(
  `^core/(?:core\\.module\\.ts|${kebab}(?:/${kebab})*/${kebab}(?:\\.${kebab})?(?:\\.(?:types|schema|d))?\\.ts)$`
);

const tests = new RegExp(
  `^(?:app\\.spec|testing/(?:control/)?${kebab}(?:\\.(?:types|d|module|stub))?|` +
    `testing/support/${kebab}(?:\\.spec)?|` +
    `database/(?:fixtures/)?${kebab}(?:\\.(?:test|fixture|d))?)\\.ts$`
);

const capability = `(?!(?:agents|tools|workflows|support|decoders|strategies|codecs|conversion|dto|entities)/)${kebab}/`;

/** Role folders inside a feature capability and the suffix their files carry. */
const roleFolders = new RegExp(
  `^(?:${capability})*(?:agents/${kebab}\\.agent|tools/${kebab}\\.tool|workflows/${kebab}\\.workflow|` +
    `workflows/support/${kebab}|support/${kebab}|decoders/${kebab}\\.decoder|strategies/${kebab}\\.strategy|` +
    `codecs/${kebab}\\.codec|conversion/${kebab}\\.(?:registry|conversion))\\.ts$`
);

const implementation = '(?:controller|service|repository|pipe|guard|filter|interceptor|middleware)';

const capabilityFiles = new RegExp(
  `^(?:${capability})*${kebab}\\.(?:${implementation}|(?:(?:service|repository)\\.)?(?:schema|types))\\.ts$`
);

const nestedModules = new RegExp(`^(?:${capability})+${kebab}\\.module\\.ts$`);

/** Host files keep their role's name and folder, inside or around their host directory. */
function featureFile(feature: string, rest: string): boolean {
  return (
    hostEntry.test(rest) ||
    portableFile(feature, rest) ||
    portableFile(feature, withoutHostDirectory(rest))
  );
}

function portableFile(feature: string, rest: string): boolean {
  const own = new RegExp(`^${feature}\\.(?:module|controller|service|repository)\\.ts$`);

  return (
    rest === 'errors.ts' ||
    rest === 'index.ts' ||
    own.test(rest) ||
    capabilityFiles.test(rest) ||
    nestedModules.test(rest) ||
    roleFolders.test(rest)
  );
}

/** A stub server sits beside the code whose dependency it stands in for. */
const stubFile = new RegExp(`^(?:${kebab}/)+${kebab}\\.stub\\.ts$`);

function sourceFile(path: string): boolean {
  if (path.endsWith('.e2e-spec.ts')) return false;

  if (stubFile.test(path)) return path.startsWith('core/') || featureOf(path) !== undefined;

  path = path.replace(/\.spec\.ts$/, '.ts');

  if (root.test(path) || core.test(path) || publicServerApi(path)) return true;

  const feature = featureOf(path);

  return feature !== undefined && featureFile(feature, path.slice(feature.length + 1));
}

const message =
  'Place server files in api/, core/ or a feature folder with their role suffix: ' +
  '<feature>.module.ts, errors.ts, *.controller|service|repository|pipe|guard|filter|interceptor|middleware.ts, ' +
  'index.ts and api.ts entries, agents/*.agent.ts, tools/*.tool.ts, ' +
  'workflows/*.workflow.ts, decoders/*.decoder.ts, dto/*.dto.ts, entities/*.entity.ts with their *.validation.ts, ' +
  'or support/*.ts; ' +
  'keep named types in adjacent *.types.ts files.';

function topLevelDeclaration(node: any): boolean {
  const parent = node.parent;

  return (
    parent.type === 'Program' ||
    (parent.type === 'ExportNamedDeclaration' && parent.parent.type === 'Program')
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const source = pathBelow(context.filename, '/packages/server/src/');
    const test = pathBelow(context.filename, '/packages/server/test/');

    if (source === null && test === null) return {};

    const implementationFile = source !== null && /\.(?:service|repository)\.ts$/.test(source);
    const checkType = (node: any) => {
      if (implementationFile && topLevelDeclaration(node))
        context.report({
          node,
          message: 'Move named service and repository types into an adjacent .types.ts file.'
        });
    };

    return {
      TSInterfaceDeclaration: checkType,
      TSTypeAliasDeclaration: checkType,
      Program(node: any) {
        const valid = source === null ? tests.test(test ?? '') : sourceFile(source);

        if (!valid)
          context.report({
            node,
            message:
              source === null
                ? 'Place RPC suites beside their controller as *.controller.spec.ts. The application bootstrap suite lives in test/app.spec.ts.'
                : message
          });
      }
    };
  }
});
