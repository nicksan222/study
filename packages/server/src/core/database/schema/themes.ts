import type { ThemeFile } from '@study/theme';

import { sqliteBoolean } from '../column-types.ts';
import { defineTable, text } from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';

export const themes = defineTable({ role: 'internal', reason: 'Presentation theme configuration' })(
  'themes',
  {
    id: text().primaryKey(),
    definition: text({ mode: 'json' }).$type<ThemeFile>().notNull(),
    builtin: sqliteBoolean().notNull().default(false)
  }
);

export const themesSeeder = defineSeeder(themes);
