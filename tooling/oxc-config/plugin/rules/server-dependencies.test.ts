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

test('host code is imported only by its own host and by tests', async ({ assert, expect }) => {
  const host =
    'Only bun host files import bun host code. Declare a host port in portable code and implement it under bun/.';
  const edges = `import { BunDatabaseModule } from '#core/database/bun';
import { BunSourcesModule } from '#sources/bun';
import { BunModule } from '#bun';
export const edges = [BunDatabaseModule, BunSourcesModule, BunModule];`;

  const diagnostics = await lintRule(
    { assert },
    'server-dependencies',
    {
      'packages/server/src/bun.module.ts': edges,
      'packages/server/src/bootstrap.ts': edges,
      'packages/server/src/main.ts': `import { serve } from './bootstrap.ts';
export const edges = [serve];`,
      'packages/server/src/core/speech/bun/bun-speech.module.ts': `import { SqliteFiles } from '#core/database/bun';
import { SpeechEngine } from '../speech-engine.ts';
import { NativeSpeech } from './native.ts';
import { Own } from '#core/speech/bun';
export const edges = [SqliteFiles, SpeechEngine, NativeSpeech, Own];`,
      'packages/server/src/core/speech/bun/index.ts': `export { BunSpeechModule } from './bun-speech.module.ts';`,
      'packages/server/src/sources/decoders/bun/zip.decoder.ts': `import { SqliteFiles } from '#core/database/bun';
import { archiveEntries } from '../../support/archive.ts';
export const edges = [SqliteFiles, archiveEntries];`,
      'packages/server/src/app.module.ts': `import { BunModule } from '#bun';
import { BunDatabaseModule } from '#core/database/bun';
export const edges = [BunModule, BunDatabaseModule];`,
      'packages/server/src/core/speech/speech.service.ts': `import { NativeSpeech } from './bun/native.ts';
import type { Pointer } from './bun/native.ts';
import { SqliteFiles } from '#core/database/bun';
import { SpeechEngine } from './speech-engine.ts';
export const edges = [NativeSpeech, SqliteFiles, SpeechEngine];
export type { Pointer };`,
      'packages/server/src/sources/sources.service.ts': `import { ZipDecoder } from './decoders/bun/zip.decoder.ts';
import { SqliteFiles } from '#core/database/bun';
const lazy = () => import('./bun/index.ts');
export const edges = [ZipDecoder, SqliteFiles, lazy];`,
      'packages/server/src/core/speech/speech.service.spec.ts': `import { NativeSpeech } from './bun/native.ts';
import { BunModule } from '#bun';
import { BunDatabaseModule } from '#core/database/bun';
export const edges = [NativeSpeech, BunModule, BunDatabaseModule];`,
      'packages/server/src/core/ai/testing/ai-mock.ts': `import { BunDatabaseModule } from '#core/database/bun';
export const edges = [BunDatabaseModule];`,
      'packages/server/src/port.ts': `import { WebModule } from './web.module.ts';
export const edges = [WebModule];`,
      'packages/server/src/web.module.ts': `import { WebDatabaseModule } from '#core/database/web';
import { BunDatabaseModule } from '#core/database/bun';
export const edges = [WebDatabaseModule, BunDatabaseModule];`,
      'packages/server/src/core/database/web/index.ts': `export { WebDatabaseModule } from './web-database.module.ts';`,
      'packages/server/src/core/database/database.service.ts': `import { WebModule } from '#web';
export const edges = [WebModule];`
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => `${filename.split('/packages/server/src/')[1]}: ${message}`)
      .sort()
  ).toEqual(
    [
      `app.module.ts: ${host}`,
      `app.module.ts: ${host}`,
      `core/database/database.service.ts: ${host.replaceAll('bun', 'web')}`,
      `core/speech/bun/bun-speech.module.ts: ${messages.own}`,
      `core/speech/speech.service.ts: ${host}`,
      `core/speech/speech.service.ts: ${host}`,
      `core/speech/speech.service.ts: ${host}`,
      `sources/sources.service.ts: ${host}`,
      `sources/sources.service.ts: ${host}`,
      `sources/sources.service.ts: ${host}`,
      `web.module.ts: ${host}`
    ].sort()
  );
});
