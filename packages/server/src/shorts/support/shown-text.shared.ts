import { z } from 'zod';

/** The longest word every text box can hold at a readable size. */
export const LONGEST_WORD = 18;

/** Text shown on screen. The limit is what the scene can draw at a readable size. */
export function shown(max: number, description: string) {
  return z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => text.split(/\s+/).every((word) => word.length <= LONGEST_WORD), {
      message: `Words on screen can have at most ${LONGEST_WORD} characters`
    })
    .describe(`${description} At most ${max} characters.`);
}
