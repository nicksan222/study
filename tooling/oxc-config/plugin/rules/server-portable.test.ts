import { test } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

const instead = 'Use a Web API, or declare a host port and implement it under bun/.';

const host = (name: string) => `${name} exists only on the bun host. ${instead}`;

const browser = (name: string, types = '') =>
  `'${name}' does not run in a browser${types}. ${instead}`;

const meta = `Only import.meta.url is the same on every host. ${instead}`;

async function report(
  assert: Parameters<typeof lintRule>[0]['assert'],
  files: Record<string, string>
) {
  const diagnostics = await lintRule({ assert }, 'server-portable', files, true);

  return diagnostics
    .map(({ filename, message }) => `${filename.split('/packages/server/src/')[1]}: ${message}`)
    .sort();
}

test('portable server code uses no host runtime global', async ({ assert, expect }) => {
  expect(
    await report(assert, {
      'packages/server/src/notes/notes.service.ts': `const file = Bun.file('notes.db');
const home = process.cwd();
const bytes: Buffer = Buffer.from('text');
const here = [__dirname, __filename];
const zlib = require('zlib');
const flag = global.flag;
const hasher = new globalThis.Bun.CryptoHasher('sha256');
type Environment = typeof Bun.env;
export const all = [file, home, bytes, here, zlib, flag, hasher];
export type { Environment };`,
      'packages/server/src/notes/notes.repository.ts': `// Bun.file and process.env are mentioned here only.
const text = 'Buffer.from(require("x")) on process';
class Repository {
  require(id: string) { return id; }
  process = 1;
}
declare const repository: Repository;
declare const options: { process: number; Buffer: number; global: boolean };
function convert(process: string, Buffer: number) { return [process, Buffer]; }
const { require } = { require: (id: string) => id };
const located = new URL('./schema.sql', import.meta.url);
interface Runtime { Bun: unknown; require(id: string): string }
export const all = [text, repository.require('1'), repository.process, options.process, options.Buffer, options.global, convert('a', 1), require('x'), located, { process: 1 }, globalThis.crypto.randomUUID()];
export type { Runtime };`
    })
  ).toEqual(
    [
      host('`Bun`'),
      host('`Bun`'),
      host('`Bun`'),
      host('`process`'),
      host('`Buffer`'),
      host('`Buffer`'),
      host('`__dirname`'),
      host('`__filename`'),
      host('`require`'),
      host('`global`')
    ]
      .map((message) => `notes/notes.service.ts: ${message}`)
      .sort()
  );
});

test('portable server code imports no host module or host-only package', async ({
  assert,
  expect
}) => {
  expect(
    await report(assert, {
      'packages/server/src/notes/notes.service.ts': `import { $ } from 'bun';
import type { BunFile } from 'bun';
import { Database } from 'bun:sqlite';
export { dlopen } from 'bun:ffi';
export * from 'bun:jsc';
import { fromBufferPromise } from 'yauzl';
import type { Request } from 'express';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { connect } from '@tursodatabase/sync';
import { FileInterceptor } from '@nestjs/platform-express';
import { sqliteTable } from 'drizzle-orm/sqlite-core';
import { expression } from 'express-ish';
import { bundle } from 'bundler';
import { createClient } from '@tursodatabase/api';
const lazy = () => import('bun:sqlite');
type Path = import('node:path').ParsedPath;
type File = import('bun').BunFile;
export const all = [$, Database, fromBufferPromise, drizzle, connect, FileInterceptor, sqliteTable, expression, bundle, createClient, lazy];
export type { BunFile, Request, Path, File };`
    })
  ).toEqual(
    [
      host("'bun'"),
      host("'bun'"),
      host("'bun'"),
      host("'bun:sqlite'"),
      host("'bun:sqlite'"),
      host("'bun:ffi'"),
      host("'bun:jsc'"),
      host("'node:path'"),
      browser('yauzl'),
      browser('express', ', and its types tie this file to it'),
      browser('drizzle-orm/bun-sqlite'),
      browser('@tursodatabase/sync'),
      browser('@nestjs/platform-express')
    ]
      .map((message) => `notes/notes.service.ts: ${message}`)
      .sort()
  );
});

test('only import.meta.url is portable', async ({ assert, expect }) => {
  expect(
    await report(assert, {
      'packages/server/src/notes/notes.service.ts': `export const url = import.meta.url;
export const directory = import.meta.dir;
export const resolved = import.meta.resolve('./notes.sql');
export const { main } = import.meta;`
    })
  ).toEqual([
    `notes/notes.service.ts: ${meta}`,
    `notes/notes.service.ts: ${meta}`,
    `notes/notes.service.ts: ${meta}`
  ]);
});

test('host files and tests keep the Bun runtime', async ({ assert, expect }) => {
  const source = `import { Database } from 'bun:sqlite';
import { fromBufferPromise } from 'yauzl';
export const all = [Database, fromBufferPromise, Bun.version, process.pid, Buffer.from(''), import.meta.dir];`;

  expect(
    await report(assert, {
      'packages/server/src/main.ts': source,
      'packages/server/src/bootstrap.ts': source,
      'packages/server/src/bun.module.ts': source,
      'packages/server/src/core/database/bun/bun-sqlite.service.ts': source,
      'packages/server/src/core/database/bun/snapshots/backup-files.ts': source,
      'packages/server/src/sources/decoders/bun/zip.decoder.ts': source,
      'packages/server/src/sources/bun/index.ts': source,
      'packages/server/src/notes/notes.service.spec.ts': source,
      'packages/server/src/settings/strategies/turso-platform.stub.ts': source,
      'packages/server/src/core/database/strategies/turso/turso-database.fixture.ts': source,
      'packages/server/src/core/ai/testing/ai-mock.ts': source,
      'packages/server/test/testing/create-test-app.ts': source,
      'packages/client/src/lib/host.ts': source,
      'packages/server/src/app.module.ts': 'export const version = Bun.version;',
      'packages/server/src/core/bundle/bundle.service.ts': 'export const version = Bun.version;',
      'packages/server/src/notes/bundles.service.ts': 'export const version = Bun.version;'
    })
  ).toEqual(
    ['app.module.ts', 'core/bundle/bundle.service.ts', 'notes/bundles.service.ts'].map(
      (file) => `${file}: ${host('`Bun`')}`
    )
  );
});
