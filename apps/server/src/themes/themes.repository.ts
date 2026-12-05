import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type { ThemeFile, ThemePage, ThemePageInput } from '@study/contracts';
import { themeFileSchema } from '@study/theme';

import type { Transaction } from '../core/database/database.service.ts';
import { and, eq, gt, preferences, sql, themes } from '../core/database/index.ts';

const selectedTheme = and(eq(preferences.scope, 'theme'), eq(preferences.key, 'selected'));

/** Persists the theme catalog and the selected theme preference. */
@Injectable()
export class ThemesRepository {
  theme(tx: Transaction, id: string): ThemeFile {
    const row = this.find(tx, id);

    if (!row) throw new StudyError('not_found', 'Theme not found');

    return row.definition;
  }

  page(tx: Transaction, { limit, before }: ThemePageInput): ThemePage {
    const rows = tx.orm
      .select()
      .from(themes)
      .where(before === undefined ? undefined : gt(themes.id, before))
      .orderBy(themes.id)
      .limit(limit + 1)
      .all();
    const items = rows.slice(0, limit).map((row) => ({ ...row.definition, builtin: row.builtin }));

    return { items, next: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
  }

  selected(tx: Transaction): string | null {
    const row = tx.orm.select().from(preferences).where(selectedTheme).get();

    if (!row) return null;

    const value: unknown = JSON.parse(row.value);

    return typeof value === 'string' ? value : null;
  }

  /** Inserts a theme, or replaces a user theme when `replace` is set; built-in themes stay. */
  save(tx: Transaction, theme: ThemeFile, replace: boolean): ThemeFile {
    const insert = tx.orm.insert(themes).values({ id: theme.id, definition: theme });
    const row = replace
      ? insert
          .onConflictDoUpdate({
            target: themes.id,
            set: { definition: theme },
            setWhere: sql`${themes.builtin}=0`
          })
          .returning()
          .get()
      : insert.onConflictDoNothing().returning().get();

    if (!row) throw new StudyError('invalid_input', 'Theme already exists or is protected');

    return row.definition;
  }

  delete(tx: Transaction, id: string): void {
    const row = this.find(tx, id);

    if (!row) throw new StudyError('not_found', 'Theme not found');

    if (row.builtin) throw new StudyError('invalid_input', 'Built-in theme is read-only');

    tx.orm.delete(themes).where(eq(themes.id, id)).run();
  }

  select(tx: Transaction, id: string | null): void {
    const value = JSON.stringify(id);

    tx.orm
      .insert(preferences)
      .values({ scope: 'theme', key: 'selected', value })
      .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value } })
      .run();
  }

  /** Every stored theme must decode and carry the identity it is stored under. */
  valid(tx: Transaction): boolean {
    return tx.orm
      .select()
      .from(themes)
      .all()
      .every((row) => themeFileSchema.safeParse(row.definition).data?.id === row.id);
  }

  private find(tx: Transaction, id: string) {
    return tx.orm.select().from(themes).where(eq(themes.id, id)).get();
  }
}
