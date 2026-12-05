import { z } from 'zod';

import { allDependencies, mutation, query } from '../../api/protocol.ts';
import {
  selectThemeInputSchema,
  themeIdInputSchema,
  themeJsonInputSchema
} from './dto/theme-inputs.dto.ts';
import { themePageInputSchema, themePageSchema } from './dto/theme-page.dto.ts';
import { themeFileSchema } from './entities/theme-file.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const writes = { changes: ['themes'] } as const;

export const themesContract = {
  list: query(themePageInputSchema, themePageSchema, reads),
  selectedTheme: query(z.object({}), z.string().nullable(), reads),
  importTheme: mutation(themeJsonInputSchema, themeFileSchema, writes),
  save: mutation(themeJsonInputSchema, themeFileSchema, writes),
  delete: mutation(themeIdInputSchema, z.void(), writes),
  select: mutation(selectThemeInputSchema, z.void(), writes)
};
