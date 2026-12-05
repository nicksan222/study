/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep application server dependencies on the edges the NestJS layout allows.        │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Features import other features through their public services and modules. Core owns shared│
 * │ infrastructure. Repositories, core stores and core/database own direct Drizzle access.   │
 * │ Controllers delegate to their service. Server imports use relative paths.                │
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
import { memberName } from '../lexical-bindings.ts';
import { typedOwner } from './synchronous-transactions.ts';

const persistence = /^drizzle-orm(?:\/|$)/;

const persistenceMessage = 'Drizzle queries belong in repositories, core stores and core/database.';

/**
 * Core files features may import: providers, modules, guards, validation pipes, injection
 * tokens, decorators and the agent base class.
 */
const coreProvider =
  /^core\/(?:[^/]+\/)*(?:[^/]+\.(?:service|module|guard|pipe|tokens|decorator|decorators)|agent\.base)$/;

function featureProvider(target: string): boolean {
  return coreProvider.test(target) || target === 'core/ai/tools/web-search.tool';
}

/** Package and alias edges: aliases drop decorator metadata, persistence stays with its owners. */
function packageEdge(source: string, persistenceOwner: boolean): string | undefined {
  if (source.startsWith('#'))
    return 'Server modules use relative imports so injected classes keep runtime metadata.';

  if (persistence.test(source) && !persistenceOwner) return persistenceMessage;

  return undefined;
}

/** Relative edges inside the server source tree. */
function relativeEdge(path: string, source: string, persistenceOwner: boolean): string | undefined {
  if (!source.startsWith('.')) return undefined;

  const target = withoutExtension(resolveRelative(path, source));

  if (target.startsWith('..')) return undefined;

  if (path.includes('/') && !target.includes('/'))
    return 'Core and feature modules never depend on application bootstrap files.';

  if (target.startsWith('core/database/') && !coreProvider.test(target))
    return persistenceOwner ? undefined : persistenceMessage;

  if (path.endsWith('.controller.ts') && target.endsWith('.repository'))
    return 'Controllers call their service and never import a repository.';

  return featureEdge(path, target);
}

function featureEdge(path: string, target: string): string | undefined {
  const feature = featureOf(path);
  const owner = featureOf(target);

  if (feature !== undefined && target.startsWith('core/') && !featureProvider(target))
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

    const spec = /\.(?:e2e-)?spec\.ts$/.test(path);
    const persistenceOwner =
      spec ||
      path.endsWith('.repository.ts') ||
      path.startsWith('core/database/') ||
      (path.startsWith('core/') && path.endsWith('.store.ts'));

    return {
      ...moduleEdges(context, (node, source) => {
        if (source === null) return;

        const message =
          packageEdge(source, persistenceOwner) ?? relativeEdge(path, source, persistenceOwner);

        if (message) context.report({ node, message });
      }),
      MemberExpression(node) {
        if (!persistenceOwner && memberName(node) === 'orm' && typedOwner(context, node.object))
          context.report({ node, message: persistenceMessage });
      }
    };
  }
});
