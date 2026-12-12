import { themeFileShape } from '@study/theme';
import { z } from 'zod';

export { themeColorKeys } from '@study/theme';
export type { ThemeFile } from '@study/theme';

export { themeFileShape as themeFileSchema };

export const themeCatalogEntrySchema = themeFileShape.extend({ builtin: z.boolean() });
