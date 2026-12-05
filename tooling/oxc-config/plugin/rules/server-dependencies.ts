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

const specFile = /\.(?:e2e-)?spec\.ts$/;

/**
 * Core files features may import: providers, modules, guards, validation pipes, injection
 * tokens, decorators and the agent base class.
 */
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

function featureProvider(target: string, typeOnly: boolean): boolean {
  return (
    coreProvider.test(target) ||
    sharedCore.has(target) ||
    (typeOnly && (target.endsWith('.types') || target === 'core/speech/voice-models'))
  );
}

function roleEdge(path: string, target: string): string | undefined {
  if (path.endsWith('.repository.ts') && featureOf(target) && target.endsWith('.service'))
    return 'Repositories do not depend on feature services.';

  const feature = featureOf(path);

  if (!feature || !path.endsWith('.controller.ts')) return undefined;

  if (target.endsWith('.repository'))
    return 'Controllers call their service and never import a repository.';

  if (featureOf(target) === feature && /\.(?:service|pipe)$/.test(target)) return undefined;

  if (/^core\/.+\.(?:guard|pipe|decorator|decorators)$/.test(target)) return undefined;

  return 'Controllers import their feature services and pipes, or core transport providers.';
}

/** Package and alias edges: aliases drop decorator metadata, persistence stays with its owners. */
function packageEdge(source: string, persistenceOwner: boolean): string | undefined {
  if (source.startsWith('#'))
    return 'Server modules use relative imports so injected classes keep runtime metadata.';

  if (persistence.test(source) && !persistenceOwner) return persistenceMessage;

  return undefined;
}

function importsApplicationEntry(path: string, target: string): boolean {
  if (specFile.test(path) && target === 'app.module') return false;

  return path.includes('/') && !target.includes('/');
}

function schemaTypeImport(path: string, target: string, typeOnly: boolean): boolean {
  return typeOnly && path.endsWith('.types.ts') && target === 'core/database/index';
}

/** Relative edges inside the server source tree. */
function relativeEdge(
  path: string,
  source: string,
  persistenceOwner: boolean,
  typeOnly: boolean
): string | undefined {
  if (!source.startsWith('.')) return undefined;

  const target = withoutExtension(resolveRelative(path, source));

  if (target.startsWith('..')) return undefined;

  if (importsApplicationEntry(path, target))
    return 'Core and feature modules never depend on application bootstrap files.';

  if (target.startsWith('core/database/') && !featureProvider(target, typeOnly))
    return persistenceOwner || schemaTypeImport(path, target, typeOnly)
      ? undefined
      : persistenceMessage;

  return roleEdge(path, target) ?? featureEdge(path, target, typeOnly);
}

function publicFeatureImport(feature: string, target: string, typeOnly: boolean): boolean {
  return (
    target === `${feature}/${feature}.service` ||
    target === `${feature}/${feature}.module` ||
    (typeOnly && target.endsWith('.types'))
  );
}

function featureEdge(path: string, target: string, typeOnly: boolean): string | undefined {
  const feature = featureOf(path);
  const owner = featureOf(target);

  if (feature !== undefined && target.startsWith('core/') && !featureProvider(target, typeOnly))
    return 'Features import core only through its exported providers and modules.';

  if (owner === undefined || owner === feature) return undefined;

  if (feature === undefined)
    return path.startsWith('core/') ? 'Core modules never depend on a feature.' : undefined;

  if (publicFeatureImport(owner, target, typeOnly)) return undefined;

  return `Import the ${owner} feature only through ${owner}.service.ts or ${owner}.module.ts.`;
}

/** Module entry points may also re-export public providers used by other features. */
function importsModuleClass(path: string, node: any, source: string): boolean {
  if (!featureOf(path) || path.endsWith('.module.ts') || !/\.module(?:\.[jt]s)?$/.test(source))
    return false;

  return node.specifiers?.some((specifier: any) => specifier.imported?.name?.endsWith('Module'));
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/src/');

    if (path === null) return {};

    const spec = specFile.test(path);
    const persistenceOwner =
      spec ||
      path.endsWith('.repository.ts') ||
      path.startsWith('core/database/') ||
      (path.startsWith('core/') && path.endsWith('.store.ts'));

    return {
      ...moduleEdges(context, (node, source, typeOnly) => {
        if (source === null) return;

        if (!spec && importsModuleClass(path, node, source)) {
          context.report({ node, message: 'Nest modules are imported by other modules.' });

          return;
        }

        const message =
          packageEdge(source, persistenceOwner) ??
          relativeEdge(path, source, persistenceOwner, typeOnly);

        if (message) context.report({ node, message });
      }),
      MemberExpression(node) {
        if (!persistenceOwner && memberName(node) === 'orm' && typedOwner(context, node.object))
          context.report({ node, message: persistenceMessage });
      }
    };
  }
});
