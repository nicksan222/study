import { Schema, SchemaTransformation } from 'effect';

import { themeColorKeys } from './keys.ts';

/** A trimmed colour value; `@study/theme` additionally requires one context-free CSS color. */
const cssColor = Schema.Trim.check(Schema.isMaxLength(128));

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
