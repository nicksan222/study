/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep application server dependencies on the edges the NestJS layout allows.       │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ A feature importing another feature's repository, agent, tool, workflow, controller or   │
 * │ other private file; a feature importing a core file that is not an exported provider;    │
 * │ core importing a feature; Drizzle or the database package outside                        │
 * │ repositories, core stores, core/database and tests; controllers importing repositories;  │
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

import {
  featureOf,
  moduleSources,
  pathBelow,
  resolveRelative,
  withoutExtension
} from '../application-layout.ts';

const persistence = /^(?:drizzle-orm|@study\/db)(?:\/|$)/;

/**
 * Core files features may import: providers, modules, guards, validation pipes, injection
 * tokens, decorators and the agent base class.
 */
const coreProvider =
  /^core\/(?:[^/]+\/)*(?:[^/]+\.(?:service|module|guard|pipe|tokens|decorator|decorators)|agent\.base)$/;

/** Package and alias edges: aliases drop decorator metadata, persistence stays with its owners. */
function packageEdge(source: string, persistenceOwner: boolean): string | undefined {
  if (source.startsWith('#'))
    return 'Server modules use relative imports so injected classes keep runtime metadata.';

  if (persistence.test(source) && !persistenceOwner)
    return 'Only repositories, core stores and core/database touch Drizzle and the database package.';

  return undefined;
}

/** Relative edges inside the server source tree. */
function relativeEdge(path: string, source: string, controller: boolean): string | undefined {
  if (!source.startsWith('.')) return undefined;

  const target = withoutExtension(resolveRelative(path, source));

  if (target.startsWith('..')) return undefined;

  if (controller && target.endsWith('.repository'))
    return 'Controllers call their service and never import a repository.';

  return featureEdge(path, target);
}

function featureEdge(path: string, target: string): string | undefined {
  const feature = featureOf(path);
  const owner = featureOf(target);

  if (feature !== undefined && target.startsWith('core/') && !coreProvider.test(target))
    return 'Features import core only through its exported providers and modules.';

  if (owner === undefined || owner === feature) return undefined;

  if (feature === undefined)
    return path.startsWith('core/') ? 'Core modules never depend on a feature.' : undefined;

  if (target === `${owner}/${owner}.service` || target === `${owner}/${owner}.module`)
    return undefined;

  return `Import the ${owner} feature only through ${owner}.service.ts or ${owner}.module.ts.`;
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/src/');

    if (path === null) return {};

    const spec = path.endsWith('.spec.ts');
    const controller = path.endsWith('.controller.ts') || path.endsWith('.controller.spec.ts');
    const persistenceOwner =
      spec ||
      path.endsWith('.repository.ts') ||
      path.startsWith('core/database/') ||
      (path.startsWith('core/') && path.endsWith('.store.ts'));

    return moduleSources((node, source) => {
      const message =
        packageEdge(source, persistenceOwner) ?? relativeEdge(path, source, controller);

      if (message) context.report({ node, message });
    });
  }
});
