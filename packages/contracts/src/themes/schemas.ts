import { color as parseColor } from '@csstools/css-color-parser';
import { parseComponentValue } from '@csstools/css-parser-algorithms';
import { tokenize } from '@csstools/css-tokenizer';
import { Schema, SchemaTransformation } from 'effect';

import { themeColorKeys } from './keys.ts';

/** One context-free CSS color, so a stored value cannot inject other declarations. */
const cssColor = Schema.Trim.check(
  Schema.makeFilter((color: string) => {
    const node = color.length <= 128 && parseComponentValue(tokenize({ css: color }));

    return Boolean(node && parseColor(node));
  })
);

const colorsSchema = Schema.Record(Schema.Literals(themeColorKeys), Schema.optional(cssColor));

const themeName = Schema.String.check(
  Schema.isMaxLength(128),
  Schema.makeFilter((name: string) => {
    for (const character of name) {
      const code = character.charCodeAt(0);

      if (code < 32 || code === 127) return false;
    }

    return name.trim() !== '';
  })
).pipe(Schema.decodeTo(Schema.Trimmed, SchemaTransformation.trim()));

/** Portable, versioned theme file. Omitted roles use the application palette. */
export const themeFileSchema = Schema.Struct({
  version: Schema.Literal(1),
  id: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/)),
  name: themeName,
  colors: Schema.optional(colorsSchema),
  light: Schema.optional(colorsSchema),
  dark: Schema.optional(colorsSchema)
});

export const themeCatalogEntrySchema = Schema.Struct({
  ...themeFileSchema.fields,
  builtin: Schema.Boolean
});
