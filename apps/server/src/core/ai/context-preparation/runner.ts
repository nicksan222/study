import { StudyError } from '@study/contracts';
import { z } from 'zod';

import { attempt, serializedBytes, sourcePassagePlanSchema } from './planner.ts';
import type { SourcePassageGroup, SourcePassagePlan } from './planner.ts';

const positive = z.int().min(1).max(Number.MAX_SAFE_INTEGER);

export const contextReductionLimitsSchema = z
  .object({
    maxResultBytes: positive,
    maxReductionBytes: positive,
    maxFanout: positive,
    maxLevels: positive
  })
  .refine((limits) => limits.maxFanout >= 2 && limits.maxFanout <= 128 && limits.maxLevels <= 32);

export type ContextReductionLimits = z.infer<typeof contextReductionLimitsSchema>;

export interface ReductionContext {
  readonly level: number;
  readonly index: number;
}

/**
 * Durable steps: a step that completed before returns its recorded value instead of running again.
 * A workflow supplies its own; outside one, every step runs directly.
 */
export interface DurableSteps {
  step<T>(name: string, schema: z.ZodType<T>, execute: () => Promise<T>): Promise<T>;
}

export const directSteps: DurableSteps = {
  step: (_name, schema, execute) => execute().then((value) => schema.parse(value))
};

export interface AcceptedSourcePlan<Ref> {
  readonly plan: SourcePassagePlan<Ref>;
  readonly limits: ContextReductionLimits;
}

/** Plans once per `name` and records the plan, so a resumed run maps the same passages. */
export async function acceptSourcePlan<Ref>(options: {
  readonly name: string;
  readonly referenceSchema: z.ZodType<Ref>;
  readonly plan: () => Promise<SourcePassagePlan<Ref>>;
  readonly preflight: () => Promise<void>;
  readonly limits: ContextReductionLimits;
  readonly steps?: DurableSteps;
}): Promise<AcceptedSourcePlan<Ref>> {
  if (!options.name.trim())
    throw new StudyError('invalid_input', 'Context preparation requires a namespace');

  const steps = options.steps ?? directSteps;
  const accepted = z.object({
    plan: sourcePassagePlanSchema(options.referenceSchema),
    limits: contextReductionLimitsSchema
  });

  await options.preflight();

  return steps.step(`${options.name}/document-processing-v1/plan`, accepted, async () => {
    await options.preflight();
    const limits = attempt(
      () => contextReductionLimitsSchema.parse(options.limits),
      'Invalid context execution limits'
    );
    const plan = await options.plan();

    return attempt(() => accepted.parse({ plan, limits }), 'Invalid context execution plan');
  });
}

/** Maps every piece of an accepted plan, then reduces the results level by level to one value. */
export async function processSourcePassages<Ref, Value>(options: {
  readonly name: string;
  readonly accepted: AcceptedSourcePlan<Ref>;
  readonly mappedSchema: z.ZodType<Value>;
  readonly preflight: () => Promise<void>;
  readonly map: (piece: SourcePassageGroup<Ref>, plan: SourcePassagePlan<Ref>) => Promise<Value>;
  readonly reduce: (
    values: readonly Value[],
    context: ReductionContext,
    plan: SourcePassagePlan<Ref>
  ) => Promise<Value>;
  /** Additional envelope budget, measured on the prompt sent to the model. */
  readonly fitsReduction?: (values: readonly Value[], context: ReductionContext) => boolean;
  readonly steps?: DurableSteps;
}): Promise<{ readonly value: Value; readonly plan: SourcePassagePlan<Ref> }> {
  const prefix = `${options.name}/document-processing-v1`;
  const steps = options.steps ?? directSteps;
  const { plan, limits } = options.accepted;
  const bounded = async (execute: () => Promise<Value>) => {
    await options.preflight();
    const value = await execute();

    return attempt(() => {
      const parsed = options.mappedSchema.parse(value);

      if (serializedBytes(parsed) > limits.maxResultBytes)
        throw new StudyError(
          'not_enough',
          'Context preparation result exceeds the declared budget'
        );

      return parsed;
    }, 'Invalid context preparation result');
  };
  let values: Value[] = [];

  for (const piece of plan.pieces) {
    await options.preflight();
    values.push(
      await steps.step(`${prefix}/map/${piece.index}`, options.mappedSchema, () =>
        bounded(() => options.map(piece, plan))
      )
    );
  }

  for (let level = 0; values.length > 1; level++) {
    if (level >= limits.maxLevels)
      throw new StudyError('not_enough', 'Document reduction exceeds the declared depth');

    const next: Value[] = [];

    for (let offset = 0; offset < values.length;) {
      const context = { level, index: next.length };
      const group = attempt(
        () => reductionGroup(values, offset, context, limits, options.fitsReduction),
        'Invalid reduction input'
      );

      offset += group.length;
      await options.preflight();
      next.push(
        await steps.step(`${prefix}/reduce/${level}/${context.index}`, options.mappedSchema, () =>
          bounded(() => options.reduce(group, context, plan))
        )
      );
    }

    values = next;
  }

  await options.preflight();

  return { value: values[0]!, plan };
}

function reductionGroup<Value>(
  values: readonly Value[],
  offset: number,
  context: ReductionContext,
  limits: ContextReductionLimits,
  fits?: (values: readonly Value[], context: ReductionContext) => boolean
): Value[] {
  const group: Value[] = [];

  while (offset < values.length && group.length < limits.maxFanout) {
    const candidate = [...group, values[offset]!];

    if (
      serializedBytes({ ...context, values: candidate }) > limits.maxReductionBytes ||
      (fits && !fits(candidate, context))
    )
      break;

    group.push(values[offset]!);
    offset++;
  }

  if (!group.length)
    throw new StudyError('not_enough', 'A document result cannot fit the reduction budget');

  return group;
}
