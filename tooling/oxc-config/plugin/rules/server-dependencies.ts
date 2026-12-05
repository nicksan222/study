/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep application server dependencies on the edges the NestJS layout allows.       │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ A feature importing another feature's repository, agent, tool, workflow, controller or   │
 * │ other private file; a feature importing a core file that is not an exported provider;    │
 * │ core importing a feature; Drizzle or the database package outside                        │
 * │ repositories, connection lifecycle and tests; controllers importing feature internals;        │
 * │ and package import aliases.                                                              │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/server/src/notes/notes.service.ts                                              │
 * │   import { ProjectsService } from '../projects/projects.service.ts';                     │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/server/src/notes/notes.service.ts                                              │
 * │   import { ProjectsRepository } from '../projects/projects.repository.ts';               │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { featureOf, pathBelow, resolveRelative, withoutExtension } from '../application-layout.ts';
import { moduleEdges } from '../architecture-imports.ts';

const persistence = /^(?:drizzle-orm|@study\/db)(?:\/|$)/;

const coreProvider =
  /^core\/(?:[^/]+\/)*(?:[^/]+\.(?:service|module|guard|pipe|tokens|decorator|decorators)|agent\.base)$/;

const sharedCore = new Set([
  'core/ai/context-preparation/evidence',
  'core/ai/tools/web-search.tool',
  'core/database/content-input',
  'core/database/impact-token',
  'core/database/page-by-id',
  'core/observability/trace',
  'core/workflows/step-outcome',
  'core/workflows/workflow-records'
]);

const sharedCoreTypes = new Set(['core/speech/voice-models']);

const transportProvider = /^core\/.+\.(?:guard|pipe|decorator|decorators)$/;

const composition = /^(?:main|bootstrap|app\.module)$/;

function packageEdge(source: string, persistenceOwner: boolean): string | undefined {
  if (source.startsWith('#'))
    return 'Server modules use relative imports so injected classes keep runtime metadata.';

  if (persistence.test(source) && !persistenceOwner)
    return 'Only feature repositories and core persistence infrastructure touch Drizzle and the database package.';

  return undefined;
}

function featureEdge(
  feature: string,
  path: string,
  target: string,
  typeOnly: boolean
): string | undefined {
  if (
    path.endsWith('.controller.ts') &&
    target !== `${feature}/${feature}.service` &&
    !transportProvider.test(target)
  )
    return 'Controllers import their feature service and core transport providers.';

  if (
    path.endsWith('.repository.ts') &&
    featureOf(target) !== undefined &&
    target.endsWith('.service')
  )
    return 'Repositories do not depend on feature services.';

  return publicFeatureEdge(feature, target, typeOnly);
}

function isPublicCore(target: string, typeOnly: boolean): boolean {
  return (
    coreProvider.test(target) || sharedCore.has(target) || (typeOnly && sharedCoreTypes.has(target))
  );
}

function publicFeatureEdge(feature: string, target: string, typeOnly: boolean): string | undefined {
  if (target.startsWith('core/') && !isPublicCore(target, typeOnly))
    return 'Features import core only through its exported providers and modules.';

  const owner = featureOf(target);

  if (owner === undefined || owner === feature) return undefined;

  if (target === `${owner}/${owner}.service` || target === `${owner}/${owner}.module`)
    return undefined;

  return `Import the ${owner} feature only through ${owner}.service.ts or ${owner}.module.ts.`;
}

function relativeEdge(path: string, source: string, typeOnly: boolean): string | undefined {
  const target = withoutExtension(resolveRelative(path, source));
  const feature = featureOf(path);

  if (composition.test(target) && path.includes('/'))
    return 'Application composition is imported only by the server entry point.';

  if (
    target.endsWith('.module') &&
    !composition.test(withoutExtension(path)) &&
    !path.endsWith('.module.ts')
  )
    return 'Nest modules are imported by other modules.';

  if (feature !== undefined) return featureEdge(feature, path, target, typeOnly);

  if (path.startsWith('core/') && featureOf(target) !== undefined)
    return 'Core modules never depend on a feature.';

  return undefined;
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/src/');

    if (path === null || path.endsWith('.spec.ts') || path.startsWith('core/workflows/testing/'))
      return {};

    const persistenceOwner =
      path.endsWith('.repository.ts') ||
      path === 'core/database/database.module.ts' ||
      path === 'core/database/database.service.ts';

    return moduleEdges(context, (node, source, typeOnly) => {
      if (source === null) return;

      const message =
        packageEdge(source, persistenceOwner) ??
        (source.startsWith('.') ? relativeEdge(path, source, typeOnly) : undefined);

      if (message) context.report({ node, message });
    });
  }
});
