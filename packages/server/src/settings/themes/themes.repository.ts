import { Injectable } from '@nestjs/common';
import { themeFileSchema } from '@study/theme';
import { and, eq, gt, sql } from 'drizzle-orm';

import type { Transaction } from '#core/database/database.service';
import { preferences, themes } from '#core/database/index';

import { readOnlyTheme, themeNotFound, themeWriteConflict } from '../errors.ts';
import type { ThemePage, ThemePageInput } from './dto/theme-page.dto.ts';
import type { ThemeFile } from './entities/theme-file.entity.ts';

const selectedTheme = and(eq(preferences.scope, 'theme'), eq(preferences.key, 'selected'));

/** Persists the theme catalog and the selected theme preference. */
@Injectable()
export class ThemesRepository {
  async theme(tx: Transaction, id: string): Promise<ThemeFile> {
    const row = await this.find(tx, id);

    if (!row) throw themeNotFound();

    return row.definition;
  }

  async page(tx: Transaction, { limit, before }: ThemePageInput): Promise<ThemePage> {
    const rows = await tx
      .select()
      .from(themes)
      .where(before === undefined ? undefined : gt(themes.id, before))
      .orderBy(themes.id)
      .limit(limit + 1)
      .all();
    const items = rows.slice(0, limit).map((row) => ({ ...row.definition, builtin: row.builtin }));

    return { items, next: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
  }

  async selected(tx: Transaction): Promise<string | null> {
    const row = await tx.select().from(preferences).where(selectedTheme).get();

    if (!row) return null;

    const value: unknown = JSON.parse(row.value);

    return typeof value === 'string' ? value : null;
  }

  /** Inserts a theme, or replaces a user theme when `replace` is set; built-in themes stay. */
  async save(tx: Transaction, theme: ThemeFile, replace: boolean): Promise<ThemeFile> {
    const insert = tx.insert(themes).values({ id: theme.id, definition: theme });
    const row = replace
      ? await insert
          .onConflictDoUpdate({
            target: themes.id,
            set: { definition: theme },
            setWhere: sql`${themes.builtin}=0`
          })
          .returning()
          .get()
      : await insert.onConflictDoNothing().returning().get();

    if (!row) throw themeWriteConflict();

    return row.definition;
  }

  async delete(tx: Transaction, id: string): Promise<void> {
    const row = await this.find(tx, id);

    if (!row) throw themeNotFound();

    if (row.builtin) throw readOnlyTheme();

    await tx.delete(themes).where(eq(themes.id, id)).run();
  }

  async select(tx: Transaction, id: string | null): Promise<void> {
    const value = JSON.stringify(id);

    await tx
      .insert(preferences)
      .values({ scope: 'theme', key: 'selected', value })
      .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value } })
      .run();
  }

  /** Every stored theme must decode and carry the identity it is stored under. */
  async valid(tx: Transaction): Promise<boolean> {
    return (await tx.select().from(themes).all()).every(
      (row) => themeFileSchema.safeParse(row.definition).data?.id === row.id
    );
  }

  private async find(tx: Transaction, id: string) {
    return tx.select().from(themes).where(eq(themes.id, id)).get();
  }
}
