import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { ThemesModule } from './themes.module.ts';
import { ThemesService } from './themes.service.ts';

async function open() {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(), ThemesModule]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();

  return module;
}

const invalid = { kind: 'invalid_input' };

function json(id: string, name = id) {
  return JSON.stringify({ version: 1, id, name, colors: { primary: ' red ' } });
}

describe('ThemesService', () => {
  test('imports, replaces and pages user themes', async () => {
    const module = await open();
    const themes = module.get(ThemesService);

    await module
      .get(DatabaseService)
      .transaction(['themes'], async (tx) => tx.orm.run(sql`DELETE FROM themes`));
    await expect(themes.theme('missing')).rejects.toThrow(NotFoundException);
    await themes.importTheme({ json: json('a') });
    await themes.importTheme({ json: json('b') });
    await expect(themes.importTheme({ json: json('a') })).rejects.toThrow(ConflictException);
    await expect(
      themes.importTheme({ json: json('bad').replace(' red ', 'nonsense') })
    ).rejects.toThrow(expect.objectContaining(invalid));
    expect((await themes.save({ json: json('a', 'Changed') })).name).toBe('Changed');

    const page = await themes.list({ limit: 1 });

    expect(page.items[0]).toMatchObject({ id: 'a', name: 'Changed', builtin: false });
    expect(page.next).toBe('a');
    expect(await themes.list({ limit: 1, before: 'a' })).toMatchObject({
      items: [{ id: 'b' }],
      next: null
    });
    expect((await themes.theme('a')).colors?.primary).toBe('red');
  });

  test('deleting the selected theme clears the selection in the same transaction', async () => {
    const module = await open();
    const themes = module.get(ThemesService);
    const database = module.get(DatabaseService);

    await themes.importTheme({ json: json('a') });
    await themes.select({ id: 'a' });
    await expect(themes.select({ id: 'missing' })).rejects.toThrow(NotFoundException);
    expect(await themes.selectedTheme()).toBe('a');
    await database.transaction([], async (tx) =>
      tx.orm.run(
        sql`CREATE TRIGGER reject_selection BEFORE UPDATE ON preferences WHEN NEW.scope = 'theme' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
      )
    );
    await expect(themes.delete({ id: 'a' })).rejects.toThrow();
    expect((await themes.theme('a')).id).toBe('a');
    expect(await themes.selectedTheme()).toBe('a');
    await database.transaction([], async (tx) => tx.orm.run(sql`DROP TRIGGER reject_selection`));
    await themes.delete({ id: 'a' });
    expect(await themes.selectedTheme()).toBeNull();
  });

  test('built-in themes are read-only and stored themes must match their identity', async () => {
    const module = await open();
    const themes = module.get(ThemesService);
    const database = module.get(DatabaseService);

    await themes.importTheme({ json: json('b') });
    await database.transaction([], async (tx) =>
      tx.orm.run(sql`UPDATE themes SET builtin = 1 WHERE id = 'b'`)
    );
    expect(
      (await themes.list({ limit: 100 })).items.find((theme) => theme.id === 'b')?.builtin
    ).toBe(true);
    await expect(themes.save({ json: json('b') })).rejects.toThrow(ConflictException);
    await expect(themes.delete({ id: 'b' })).rejects.toThrow(BadRequestException);
    expect(await database.read((tx) => themes.validateBackup(tx))).toBe(true);
    await database.transaction([], async (tx) =>
      tx.orm.run(sql`UPDATE themes SET definition = json_set(definition, '$.id', 'c')`)
    );
    expect(await database.read((tx) => themes.validateBackup(tx))).toBe(false);
  });
});
