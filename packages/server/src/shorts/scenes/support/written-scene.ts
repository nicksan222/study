import { z } from 'zod';

import { sceneSchema } from './scenes.ts';

/**
 * Providers only accept schemas in which every field is required, and answer a value that breaks a
 * limit with a failure that does not say which one. Writers are therefore held to the shape of a
 * scene here, with every limit moved into the descriptions, and `ScriptCheck` explains what to fix.
 */
const loosened: Partial<Record<z.core.$ZodTypeDef['type'], (schema: never) => z.ZodType>> = {
  string: () => z.string(),
  number: () => z.number(),
  optional: (schema: z.ZodOptional) => loosen(schema.def.innerType).nullable(),
  array: (schema: z.ZodArray) => z.array(loosen(schema.def.element)),
  object: (schema: z.ZodObject) =>
    z.object(
      Object.fromEntries(
        Object.entries(schema.def.shape).map(([name, field]) => [name, loosen(field)])
      )
    ),
  union: (schema: z.ZodUnion) => z.union(schema.def.options.map(loosen))
};

function loosen(schema: z.core.$ZodType): z.ZodType {
  const { description: meaning } = schema as z.ZodType;
  const loose = loosened[schema._zod.def.type]?.(schema as never) ?? (schema as z.ZodType);
  const description = [meaning, limitsOf(schema)].filter(Boolean).join(' ');

  return description ? loose.describe(description) : loose;
}

/** The limits of one field in words, for a writer whose schema cannot hold them. */
function limitsOf(schema: z.core.$ZodType): string | undefined {
  const { type } = schema._zod.def;

  if (type !== 'string' && type !== 'number' && type !== 'array') return undefined;

  const limits = z.toJSONSchema(schema);

  if (type === 'string')
    return limits.maxLength ? `At most ${limits.maxLength} characters.` : undefined;

  if (type === 'array') return inWords(limits.minItems, limits.maxItems, ' of them.');

  // An integer without a maximum of its own reports the largest there is.
  const most = limits.maximum === Number.MAX_SAFE_INTEGER ? undefined : limits.maximum;
  const least = limits.minimum === Number.MIN_SAFE_INTEGER ? undefined : limits.minimum;

  return inWords(least, most, '.');
}

/** A range as a sentence, closed by `ending`. */
function inWords(least: number | undefined, most: number | undefined, ending: string) {
  if (least === undefined) return most === undefined ? undefined : `At most ${most}${ending}`;

  if (most === undefined) return `At least ${least}${ending}`;

  return least === most ? `Exactly ${most}${ending}` : `From ${least} to ${most}${ending}`;
}

/** Any scene as a model writes it: the right fields, not yet checked against their limits. */
export const writtenSceneSchema = loosen(sceneSchema);
