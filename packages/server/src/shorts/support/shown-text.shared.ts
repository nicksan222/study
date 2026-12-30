import { z } from 'zod';

/**
 * Text shown on screen. The limit is what the scene can draw at a readable size. Words may have any
 * length: lettering breaks the ones that do not fit, and scripts written without spaces.
 */
export const shown = (max: number, description: string) =>
  z.string().trim().min(1).max(max).describe(description);
