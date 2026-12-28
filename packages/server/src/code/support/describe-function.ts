import type { AnySchema } from '@orpc/contract';

import { openApiConverter } from '#core/rpc';

import type { StudyFunction } from '../study-functions.service.types.ts';

/** What the model reads about a function before calling it. */
export interface FunctionDescription {
  readonly name: string;
  readonly changesData: boolean;
  /** JSON Schema of the single argument. */
  readonly input: unknown;
  /** JSON Schema of the resolved value, shortened when it is long. */
  readonly output: unknown;
}

const outputCharacters = 3_000;

export function describeFunction({
  path,
  changesData,
  procedure
}: StudyFunction): FunctionDescription {
  const { inputSchema, outputSchema } = procedure['~orpc'];

  return {
    name: path,
    changesData,
    input: jsonSchema(inputSchema, 'input'),
    output: shortened(jsonSchema(outputSchema, 'output'))
  };
}

function jsonSchema(schema: AnySchema | undefined, strategy: 'input' | 'output'): unknown {
  return schema && openApiConverter.condition(schema)
    ? openApiConverter.convert(schema, { strategy })[1]
    : {};
}

/** Keeps the outer levels of a long schema, as many as fit. */
function shortened(schema: unknown): unknown {
  for (const depth of [Infinity, 6, 4, 2]) {
    const outline = outlined(schema, depth);

    if (JSON.stringify(outline).length <= outputCharacters) return outline;
  }

  return 'Too long to show. Return Object.keys(result) to see its fields.';
}

function outlined(value: unknown, depth: number): unknown {
  if (typeof value !== 'object' || value === null) return value;

  if (depth === 0) return '…';

  if (Array.isArray(value)) return value.map((item) => outlined(item, depth - 1));

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, outlined(item, depth - 1)])
  );
}
