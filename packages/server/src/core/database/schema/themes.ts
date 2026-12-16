import type { ThemeFile } from '@study/theme';

import { defineSeeder } from '../seeder.ts';
import { defineTable, sqliteBoolean, text } from './shared.ts';

export const themes = defineTable({ role: 'internal', reason: 'Presentation theme configuration' })(
  'themes',
  {
    id: text().primaryKey(),
    definition: text({ mode: 'json' }).$type<ThemeFile>().notNull(),
    builtin: sqliteBoolean().notNull().default(false)
  }
);

export const themesSeeder = defineSeeder(themes);
