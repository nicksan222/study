import { test } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

const messages = {
  alias: 'Import a module only through its exported #alias entry.',
  bootstrap: 'Core and feature modules never depend on application bootstrap files.',
  controller: 'Controllers call their service and never import a repository.',
  core: 'Core modules never depend on a feature.',
  entry:
    'Module entries export services, modules and types; keep repositories, controllers, agents, tools and workflows private.',
  module: 'Nest modules are imported by other modules.',
  own: 'Import files of your own module relatively, not through its alias.',
  persistence:
    'Drizzle queries and #schema tables belong in repositories, core stores and core/database.',
  relative: 'Import another module only through its #alias entry, never by relative path.'
};

test('server modules import each other only through their exported entries', async ({
  assert,
  expect
}) => {
  const diagnostics = await lintRule(
    { assert },
    'server-dependencies',
    {
      'packages/server/src/notes/notes.service.ts': `import { ProjectsService } from '#projects';
import { projectsContract } from '#projects/api';
import { DatabaseService } from '#core/database';
import { errorPayload } from '#api/errors';
import { NotesRepository } from './notes.repository.ts';
import { ProjectsRepository } from '../projects/projects.repository.ts';
import { Clock } from '../core/clock/clock.service.ts';
import { ClockService } from '#core/clock/clock.service';
import { ProjectsModule } from '#projects';
import { NotesRepository as Own } from '#notes';
import { notes } from '#schema';
import { eq } from 'drizzle-orm';
import { serve } from '#app';
export const edges = [ProjectsService, projectsContract, DatabaseService, errorPayload, NotesRepository, ProjectsRepository, Clock, ClockService, ProjectsModule, Own, notes, eq, serve];`,
      'packages/server/src/notes/overview.service.ts': `import type { Transaction } from '#core/database';
export function rows(tx: Transaction) { return tx.orm.select().all(); }`,
      'packages/server/src/notes/notes.module.ts': `import { ProjectsModule } from '#projects';
export const edges = [ProjectsModule];`,
      'packages/server/src/notes/notes.repository.ts': `import { eq } from 'drizzle-orm';
import { notes } from '#schema';
export const edges = [eq, notes];`,
      'packages/server/src/notes/notes.repository.types.ts': `import type { notes } from '#schema';
export type Row = typeof notes.$inferSelect;`,
      'packages/server/src/notes/notes.controller.ts': `import { NotesRepository } from './notes.repository.ts';
export const edges = [NotesRepository];`,
      'packages/server/src/notes/index.ts': `export { NotesModule } from './notes.module.ts';
export { NotesService } from './notes.service.ts';
export { NotesRepository } from './notes.repository.ts';`,
      'packages/server/src/core/live/live.gateway.ts': `import { NotesService } from '#notes';
import { notesContract } from '#notes/api';
import { sql } from '../database/db.ts';
export const edges = [NotesService, notesContract, sql];`,
      'packages/server/src/core/database/snapshots/restore.ts': `import { sql } from '../db.ts';
import { notes } from '#schema';
export const edges = [sql, notes];`,
      'packages/server/src/notes/notes.service.spec.ts': `import { AppModule } from '#app';
import { notes } from '#schema';
import { ProjectsModule } from '#projects';
import { harness } from '#test/testing/support/harness';
export const edges = [AppModule, notes, ProjectsModule, harness];`
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => `${filename.split('/packages/server/src/')[1]}: ${message}`)
      .sort()
  ).toEqual(
    [
      `core/live/live.gateway.ts: ${messages.core}`,
      `core/live/live.gateway.ts: ${messages.relative}`,
      `notes/index.ts: ${messages.entry}`,
      `notes/notes.controller.ts: ${messages.controller}`,
      `notes/notes.service.ts: ${messages.alias}`,
      `notes/notes.service.ts: ${messages.bootstrap}`,
      `notes/notes.service.ts: ${messages.module}`,
      `notes/notes.service.ts: ${messages.own}`,
      `notes/notes.service.ts: ${messages.persistence}`,
      `notes/notes.service.ts: ${messages.persistence}`,
      `notes/notes.service.ts: ${messages.relative}`,
      `notes/notes.service.ts: ${messages.relative}`,
      `notes/overview.service.ts: ${messages.persistence}`
    ].sort()
  );
});
