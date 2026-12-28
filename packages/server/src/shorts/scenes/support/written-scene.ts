import { z } from 'zod';

import { sceneSchema } from './scenes.ts';

type Loosen = (schema: z.core.$ZodType) => z.ZodType;

/**
 * Providers only accept schemas in which every field is required, and answer a value that breaks a
 * limit with a failure that does not say which one. Writers are therefore held to the shape of a
 * scene here, with the limits left in the descriptions, and `ScriptCheck` explains what to fix.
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

const loosen: Loosen = (schema) => {
  const { description } = schema as z.ZodType;
  const loose = loosened[schema._zod.def.type]?.(schema as never) ?? (schema as z.ZodType);

  return description === undefined ? loose : loose.describe(description);
};

/** Any scene as a model writes it: the right fields, not yet checked against their limits. */
export const writtenSceneSchema = loosen(sceneSchema);
