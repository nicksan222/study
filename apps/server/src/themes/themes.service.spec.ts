import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { StudyError, themeFailureSchema } from '@study/contracts';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { sql } from '../core/database/index.ts';
import { ThemesService } from './themes.service.ts';

const apps: TestApp[] = [];

async function open() {
  const app = await createTestApp();

  apps.push(app);

  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const invalid = { kind: 'invalid_input' };

function json(id: string, name = id) {
  return JSON.stringify({ version: 1, id, name, colors: { primary: ' red ' } });
}

describe('ThemesService', () => {
  test('imports, replaces and pages user themes', async () => {
    const app = await open();
    const themes = app.get(ThemesService);

    app.get(DatabaseService).transaction(['themes'], (tx) => tx.orm.run(sql`DELETE FROM themes`));
    expect(() => themes.theme('missing')).toThrow(NotFoundException);
    themes.importTheme({ json: json('a') });
    themes.importTheme({ json: json('b') });
    expect(() => themes.importTheme({ json: json('a') })).toThrow(ConflictException);
    expect(() => themes.importTheme({ json: json('bad').replace(' red ', 'nonsense') })).toThrow(
      expect.objectContaining(invalid)
    );
    expect(themes.save({ json: json('a', 'Changed') }).name).toBe('Changed');

    const page = themes.list({ limit: 1 });

    expect(page.items[0]).toMatchObject({ id: 'a', name: 'Changed', builtin: false });
    expect(page.next).toBe('a');
    expect(themes.list({ limit: 1, before: 'a' })).toMatchObject({
      items: [{ id: 'b' }],
      next: null
    });
    expect(themes.theme('a').colors?.primary).toBe('red');
  });

  test('deleting the selected theme clears the selection in the same transaction', async () => {
    const app = await open();
    const themes = app.get(ThemesService);
    const database = app.get(DatabaseService);

    themes.importTheme({ json: json('a') });
    themes.select({ id: 'a' });
    expect(() => themes.select({ id: 'missing' })).toThrow(NotFoundException);
    expect(themes.selectedTheme()).toBe('a');
    database.transaction([], (tx) =>
      tx.orm.run(
        sql`CREATE TRIGGER reject_selection BEFORE UPDATE ON preferences WHEN NEW.scope = 'theme' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
      )
    );
    expect(() => themes.delete({ id: 'a' })).toThrow();
    expect(themes.theme('a').id).toBe('a');
    expect(themes.selectedTheme()).toBe('a');
    database.transaction([], (tx) => tx.orm.run(sql`DROP TRIGGER reject_selection`));
    themes.delete({ id: 'a' });
    expect(themes.selectedTheme()).toBeNull();
  });

  test('built-in themes are read-only and stored themes must match their identity', async () => {
    const app = await open();
    const themes = app.get(ThemesService);
    const database = app.get(DatabaseService);

    themes.importTheme({ json: json('b') });
    database.transaction([], (tx) => tx.orm.run(sql`UPDATE themes SET builtin = 1 WHERE id = 'b'`));
    expect(themes.list({ limit: 100 }).items.find((theme) => theme.id === 'b')?.builtin).toBe(true);
    expect(() => themes.save({ json: json('b') })).toThrow(ConflictException);
    expect(() => themes.delete({ id: 'b' })).toThrow(BadRequestException);
    expect(database.read((tx) => themes.validateBackup(tx))).toBe(true);
    database.transaction([], (tx) =>
      tx.orm.run(sql`UPDATE themes SET definition = json_set(definition, '$.id', 'c')`)
    );
    expect(database.read((tx) => themes.validateBackup(tx))).toBe(false);
  });

  test('procedures are served over RPC with typed failures', async () => {
    const { client } = await open();

    await expect(client.themes.importTheme({ json: '{}' })).rejects.toMatchObject({
      kind: 'invalid_input',
      reason: 'themes.invalid_file'
    });
    await client.themes.importTheme({
      json: JSON.stringify({ version: 1, id: 'rpc-test', name: 'RPC' })
    });
    const conflict = await client.themes
      .importTheme({ json: json('rpc-test') })
      .catch((error: unknown) => error);

    expect(conflict).toBeInstanceOf(StudyError);

    const failure = themeFailureSchema.parse(conflict);

    expect(failure.reason).toBe('themes.write_conflict');
    expect(conflict).toMatchObject({ cause: { status: 409, data: failure } });

    await client.themes.select({ id: 'rpc-test' });
    expect(await client.themes.selectedTheme({})).toBe('rpc-test');
    expect(
      (await client.themes.list({ limit: 100 })).items.find((theme) => theme.id === 'rpc-test')
        ?.name
    ).toBe('RPC');
    await client.themes.delete({ id: 'rpc-test' });
    expect(await client.themes.selectedTheme({})).toBeNull();
  });
});
