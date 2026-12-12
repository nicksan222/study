import { color as parseColor } from '@csstools/css-color-parser';
import { parseComponentValue } from '@csstools/css-parser-algorithms';
import { tokenize } from '@csstools/css-tokenizer';
import { z } from 'zod';

import { themeColorKeys } from './keys.ts';

/** A trimmed colour value. Portable file validation additionally checks CSS syntax. */
const cssColor = z.string().trim().max(128);

const colorsSchema = z.partialRecord(z.enum(themeColorKeys), cssColor.optional());

function printableName(name: string) {
  for (const character of name) {
    const code = character.charCodeAt(0);

    if (code < 32 || code === 127) return false;
  }

  return name.trim() !== '';
}

const themeName = z.string().max(128).refine(printableName).trim();

/** Portable, versioned theme file. Omitted roles use the application palette. */
export const themeFileShape = z.object({
  version: z.literal(1),
  id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/),
  name: themeName,
  colors: colorsSchema.optional(),
  light: colorsSchema.optional(),
  dark: colorsSchema.optional()
});

export type ThemeFile = z.infer<typeof themeFileShape>;

function isCssColor(color: string | undefined): boolean {
  const node = color !== undefined && parseComponentValue(tokenize({ css: color }));

  return Boolean(node && parseColor(node));
}

/** Theme file whose colors are each one context-free CSS color, so a value cannot inject other declarations. */
export const themeFileSchema = themeFileShape
  .strict()
  .refine((file) =>
    [file.colors, file.light, file.dark].every((colors) =>
      Object.values(colors ?? {}).every(isCssColor)
    )
  );

export function parseTheme(json: string): ThemeFile {
  if (json.length > 65536) throw new RangeError('Theme file is too large');

  return themeFileSchema.parse(
    JSON.parse(json, (key: string, value: unknown) => {
      if (key === '__proto__') throw new TypeError('Theme file contains a prototype key');

      return value;
    })
  );
}

export function serializeTheme(theme: ThemeFile): string {
  const { version, id, name, colors, light, dark } = theme;

  return JSON.stringify(
    parseTheme(JSON.stringify({ version, id, name, colors, light, dark })),
    null,
    2
  );
}
