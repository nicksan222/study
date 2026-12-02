import { sql } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Checks theme catalog paging, serialization, selection, and transactional mutation  │
 * │ rules.                                                                                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises themes catalog, mutations and selection preserve transactional rules.        │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Option } from 'effect';

import { Themes } from '#server/features/themes/index';

test.server.stable(
  'themes catalog, mutations and selection preserve transactional rules',
  async ({ feature, expect }) => {
    const host = await feature(Themes.layer);
    const { orm } = host.context.db;
    const themes = await host.use(Themes);
    const json = (id: string, name = id) =>
      JSON.stringify({ version: 1, id, name, colors: { primary: ' red ' } });
    const invalid = { kind: 'invalid_input' };
    const missing = { kind: 'not_found' };

    orm.run(sql`DELETE FROM themes`);
    expect(Option.isNone(await themes.findTheme('missing'))).toBe(true);
    await expect(themes.theme('missing')).rejects.toMatchObject(missing);
    await themes.importTheme({ json: json('a') });
    await themes.importTheme({ json: json('b') });
    await expect(themes.importTheme({ json: json('a') })).rejects.toMatchObject(invalid);
    expect((await themes.saveTheme({ json: json('a', 'Changed') })).name).toBe('Changed');
    const page = await themes.themes({ limit: 1 });

    expect(page.items[0]).toMatchObject({ id: 'a', builtin: false });
    expect(page.next).toBe('a');
    expect((await themes.themes({ limit: 1, before: 'a' })).next).toBeNull();
    expect(JSON.parse(await themes.exportTheme({ id: 'a' })).colors.primary).toBe('red');
    await expect(
      themes.importTheme({ json: json('bad').replace(' red ', 'nonsense') })
    ).rejects.toMatchObject(invalid);
    await themes.selectTheme({ id: 'a' });
    await expect(themes.selectTheme({ id: 'missing' })).rejects.toMatchObject(missing);
    expect(await themes.selectedTheme()).toBe('a');
    orm.run(
      sql`CREATE TRIGGER reject_selection BEFORE UPDATE ON preferences WHEN NEW.scope = 'theme' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(themes.deleteTheme({ id: 'a' })).rejects.toBeDefined();
    expect((await themes.theme('a')).id).toBe('a');
    expect(await themes.selectedTheme()).toBe('a');
    orm.run(sql`DROP TRIGGER reject_selection`);
    await themes.deleteTheme({ id: 'a' });
    expect(await themes.selectedTheme()).toBeNull();
    orm.run(sql`UPDATE themes SET builtin = 1 WHERE id = 'b'`);
    expect((await themes.themes({ limit: 100 })).items[0]?.builtin).toBe(true);
    await expect(themes.saveTheme({ json: json('b') })).rejects.toMatchObject(invalid);
    await expect(themes.deleteTheme({ id: 'b' })).rejects.toMatchObject(invalid);
  }
);
