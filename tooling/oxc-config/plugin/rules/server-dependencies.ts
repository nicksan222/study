/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep application server dependencies on the edges the NestJS layout allows.       │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ A feature importing another feature's repository, agent, tool, workflow, controller or   │
 * │ other private file; core importing a feature; Drizzle or the database package outside    │
 * │ repositories, core stores, core/database and tests; controllers importing repositories;  │
 * │ package import aliases; and the functional runtime package family.                       │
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

const runtimePackages = /^(?:effect|@effect\/[^/]+)(?:\/|$)/;

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/src/');

    if (path === null) return {};

    const feature = featureOf(path);
    const spec = path.endsWith('.spec.ts');
    const controller = path.endsWith('.controller.ts') || path.endsWith('.controller.spec.ts');
    const persistenceOwner =
      spec ||
      path.endsWith('.repository.ts') ||
      path.startsWith('core/database/') ||
      (path.startsWith('core/') && path.endsWith('.store.ts'));

    return moduleSources((node, source) => {
      const report = (message: string) => context.report({ node, message });

      if (runtimePackages.test(source)) {
        report('Server modules use NestJS providers and Bun APIs; do not import this package.');

        return;
      }

      if (source.startsWith('#')) {
        report('Server modules use relative imports so injected classes keep runtime metadata.');

        return;
      }

      if (persistence.test(source)) {
        if (!persistenceOwner)
          report(
            'Only repositories, core stores and core/database touch Drizzle and the database package.'
          );

        return;
      }

      if (!source.startsWith('.')) return;

      const target = withoutExtension(resolveRelative(path, source));

      if (target.startsWith('..')) return;

      const owner = featureOf(target);

      if (controller && target.endsWith('.repository'))
        report('Controllers call their service and never import a repository.');

      if (owner === undefined || owner === feature) return;

      if (feature === undefined && path.startsWith('core/')) {
        report('Core modules never depend on a feature.');

        return;
      }

      if (
        feature !== undefined &&
        target !== `${owner}/${owner}.service` &&
        target !== `${owner}/${owner}.module`
      )
        report(
          `Import the ${owner} feature only through ${owner}.service.ts or ${owner}.module.ts.`
        );
    });
  }
});
