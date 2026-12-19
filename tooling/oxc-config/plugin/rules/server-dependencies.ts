/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep server modules behind the entry points they export.                           │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Each feature and core submodule exports its public surface from `index.ts` (and a        │
 * │ feature's browser-safe surface from `api.ts`). Other modules import only those entries,  │
 * │ through the `#<module>` aliases; relative imports stay inside their module. Tables come  │
 * │ from `#schema` and Drizzle stays with repositories, core stores and core/database.       │
 * │ Host code (`bun/` directories, `#bun` and the `#<module>/bun` entries) is imported only  │
 * │ by files of the same host and by tests; portable code reaches it through a host port.    │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/src/notes/notes.service.ts                                          │
 * │   import { ProjectsService } from '#projects';                                           │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // packages/server/src/notes/notes.service.ts                                          │
 * │   import { ProjectsRepository } from '../projects/projects.repository.ts';               │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import {
  featureOf,
  pathBelow,
  serverHostOf,
  serverImportTarget,
  serverModuleOf,
  serverTestSource
} from '../application-layout.ts';
import { moduleEdges } from '../architecture-imports.ts';
import { memberName } from '../lexical-bindings.ts';
import { typedOwner } from './synchronous-transactions.ts';

const persistence = /^drizzle-orm(?:\/|$)/;

const persistenceMessage =
  'Drizzle queries and #schema tables belong in repositories, core stores and core/database.';

const specFile = /\.spec\.ts$/;

const testAlias = /^#test\//;

const entryFile = /^(?:core\/)?[a-z0-9-]+\/(?:index|api)\.ts$/;

const privateRole = /\.(?:repository|controller|agent|tool|workflow)$/;

/** Host code is wired in by its host module; portable code only declares the port it needs. */
function hostEdge(path: string, target: string): string | undefined {
  const host = serverHostOf(target);

  if (host === undefined || serverHostOf(path) === host || serverTestSource(path)) return undefined;

  return `Only ${host} host files import ${host} host code. Declare a host port in portable code and implement it under ${host}/.`;
}

function relativeEdge(path: string, target: string): string | undefined {
  const module = serverModuleOf(path);

  if (serverModuleOf(target) === module) return undefined;

  return 'Import another module only through its #alias entry, never by relative path.';
}

function aliasEdge(path: string, target: string | null): string | undefined {
  if (target === null) return 'Import a module only through its exported #alias entry.';

  const module = serverModuleOf(path);

  if (module !== '' && serverModuleOf(target) === module)
    return 'Import files of your own module relatively, not through its alias.';

  if (path.startsWith('core/') && featureOf(target) && !target.endsWith('/api'))
    return 'Core modules never depend on a feature.';

  if (target === 'app.module' && !specFile.test(path))
    return 'Core and feature modules never depend on application bootstrap files.';

  return hostEdge(path, target);
}

function roleEdge(path: string, target: string): string | undefined {
  if (path.endsWith('.controller.ts') && target.endsWith('.repository'))
    return 'Controllers call their service and never import a repository.';

  if (entryFile.test(path) && featureOf(path) && privateRole.test(target))
    return 'Module entries export services, modules and types; keep repositories, controllers, agents, tools and workflows private.';

  return undefined;
}

/** Only modules import Nest modules: other files receive providers by injection. */
function importsModuleClass(path: string, node: any): boolean {
  if (!featureOf(path) || path.endsWith('.module.ts') || entryFile.test(path)) return false;

  return (node.specifiers ?? []).some((specifier: any) => {
    const binding = specifier.imported ?? specifier.local;

    return (binding?.name ?? binding?.value)?.endsWith('Module');
  });
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/src/');

    if (path === null) return {};

    const spec = specFile.test(path);
    const persistenceOwner =
      spec ||
      path.endsWith('.repository.ts') ||
      path.startsWith('core/database/') ||
      (path.startsWith('core/') && path.endsWith('.store.ts'));

    function persistenceEdge(source: string, typeOnly: boolean): string | undefined {
      const typeDeclaration = typeOnly && path!.endsWith('.types.ts');
      const restricted = persistence.test(source) || (source === '#schema' && !typeDeclaration);

      return restricted && !persistenceOwner ? persistenceMessage : undefined;
    }

    const localEdge = (target: string) =>
      relativeEdge(path!, target) ?? hostEdge(path!, target) ?? roleEdge(path!, target);

    function edge(node: any, source: string, typeOnly: boolean): string | undefined {
      // Tables have one public home, so `#schema` needs no further alias checks.
      if (persistence.test(source) || source === '#schema')
        return persistenceEdge(source, typeOnly);

      if (testAlias.test(source) || !/^[.#]/.test(source)) return undefined;

      const target = serverImportTarget(context.filename, source);

      if (source.startsWith('.')) return target === null ? undefined : localEdge(target);

      if (!spec && importsModuleClass(path!, node))
        return 'Nest modules are imported by other modules.';

      return aliasEdge(path!, target);
    }

    return {
      ...moduleEdges(context, (node, source, typeOnly) => {
        if (source === null) return;

        const message = edge(node, source, typeOnly);

        if (message) context.report({ node, message });
      }),
      MemberExpression(node) {
        if (!persistenceOwner && memberName(node) === 'orm' && typedOwner(context, node.object))
          context.report({ node, message: persistenceMessage });
      }
    };
  }
});
