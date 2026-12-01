/** @file Executes bounded context preparation through official native workflow Activities. */

import { StudyError } from '@study/contracts';
import type { Failure } from '@study/contracts';
import { Effect, Schema } from 'effect';

import { resumableActivity } from '#server/platform/definitions/define-activity';

import { sourcePassagePlanSchema, serializedBytes } from './planner.ts';
import type { SourcePassageGroup, SourcePassagePlan } from './planner.ts';

const positive = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })
);

const contextReductionLimitsSchema = Schema.Struct({
  maxResultBytes: positive,
  maxReductionBytes: positive,
  maxFanout: positive,
  maxLevels: positive
}).check(
  Schema.makeFilter(
    (limits) => limits.maxFanout >= 2 && limits.maxFanout <= 128 && limits.maxLevels <= 32
  )
);

/** Runs synchronous validation, keeping typed failures and wrapping any other throw. */
export function tryStudy<A>(operation: () => A, message: string) {
  return Effect.try({
    try: operation,
    catch: (cause) =>
      cause instanceof StudyError ? cause : new StudyError('invalid_input', message, { cause })
  });
}

export function asStudyError(error: Failure) {
  return error instanceof StudyError
    ? error
    : new StudyError(error.kind, error.message, {
        retryAfterMs: error.retryAfterMs,
        ...(error.resource ? { resource: error.resource } : {})
      });
}

/** Binds a caller preflight to its services and reports public failures as `StudyError`. */
export function bindPreflight<R>(preflight: Effect.Effect<unknown, Failure, R>) {
  return Effect.map(Effect.context<R>(), (services) =>
    preflight.pipe(Effect.provideContext(services), Effect.asVoid, Effect.mapError(asStudyError))
  );
}

export type ContextReductionLimits = typeof contextReductionLimitsSchema.Type;

export interface ReductionContext {
  readonly level: number;
  readonly index: number;
}

export function acceptSourcePlan<Ref, R>(options: {
  readonly name: string;
  readonly referenceSchema: Schema.Codec<Ref, unknown>;
  readonly plan: Effect.Effect<SourcePassagePlan<Ref>, Failure, R>;
  readonly preflight: Effect.Effect<unknown, Failure, R>;
  readonly limits: ContextReductionLimits;
}) {
  return Effect.gen(function* () {
    if (!options.name.trim())
      return yield* Effect.fail(
        new StudyError('invalid_input', 'Context preparation requires a namespace')
      );

    const prefix = `${options.name}/document-processing-v1`;
    const acceptedSchema = Schema.Struct({
      plan: sourcePassagePlanSchema(options.referenceSchema),
      limits: contextReductionLimitsSchema
    });

    yield* options.preflight;

    return yield* resumableActivity({
      name: `${prefix}/plan`,
      success: acceptedSchema,
      execute: Effect.gen(function* () {
        yield* options.preflight;
        const limits = yield* tryStudy(
          () => Schema.decodeUnknownSync(contextReductionLimitsSchema)(options.limits),
          'Invalid context execution limits'
        );
        const plan = yield* options.plan;

        return yield* tryStudy(
          () => Schema.decodeUnknownSync(Schema.toType(acceptedSchema))({ plan, limits }),
          'Invalid context execution plan'
        );
      })
    });
  });
}

/** Maps and reduces a plan already accepted by `acceptSourcePlan` under the same `name`. */
export function processSourcePassages<Ref, Value, R>(options: {
  readonly name: string;
  readonly accepted: {
    readonly plan: SourcePassagePlan<Ref>;
    readonly limits: ContextReductionLimits;
  };
  readonly mappedSchema: Schema.Codec<Value, unknown>;
  readonly preflight: Effect.Effect<unknown, Failure, R>;
  readonly map: (
    piece: SourcePassageGroup<Ref>,
    plan: SourcePassagePlan<Ref>
  ) => Effect.Effect<Value, Failure, R>;
  readonly reduce: (
    values: readonly Value[],
    context: ReductionContext,
    plan: SourcePassagePlan<Ref>
  ) => Effect.Effect<Value, Failure, R>;
  /** Additional wire-envelope budget, measured using the same prompt sent to the model. */
  readonly fitsReduction?: (values: readonly Value[], context: ReductionContext) => boolean;
}) {
  return Effect.gen(function* () {
    const prefix = `${options.name}/document-processing-v1`;
    const { plan, limits } = options.accepted;
    const jsonSchema = Schema.toCodecJson(options.mappedSchema);
    const bounded = (effect: Effect.Effect<Value, Failure, R>) =>
      effect.pipe(
        Effect.flatMap((value) =>
          tryStudy(() => {
            if (serializedBytes(Schema.encodeSync(jsonSchema)(value)) > limits.maxResultBytes)
              throw new StudyError(
                'not_enough',
                'Context preparation result exceeds the declared budget'
              );

            return Schema.decodeUnknownSync(options.mappedSchema)(
              Schema.encodeSync(options.mappedSchema)(value)
            );
          }, 'Invalid context preparation result')
        )
      );
    let values: Value[] = [];

    for (const piece of plan.pieces) {
      yield* options.preflight;
      const value = yield* resumableActivity({
        name: `${prefix}/map/${piece.index}`,
        success: options.mappedSchema,
        execute: bounded(
          options.preflight.pipe(Effect.andThen(Effect.suspend(() => options.map(piece, plan))))
        )
      });

      values.push(value);
    }

    for (let level = 0; values.length > 1; level++) {
      if (level >= limits.maxLevels)
        return yield* Effect.fail(
          new StudyError('not_enough', 'Document reduction exceeds the declared depth')
        );

      const next: Value[] = [];

      for (let offset = 0; offset < values.length;) {
        const context = { level, index: next.length };
        const group = yield* tryStudy(
          () =>
            reductionGroup(
              values,
              offset,
              context,
              limits,
              Schema.encodeSync(jsonSchema),
              options.fitsReduction
            ),
          'Invalid reduction input'
        );

        offset += group.length;
        yield* options.preflight;
        next.push(
          yield* resumableActivity({
            name: `${prefix}/reduce/${level}/${context.index}`,
            success: options.mappedSchema,
            execute: bounded(
              options.preflight.pipe(
                Effect.andThen(Effect.suspend(() => options.reduce(group, context, plan)))
              )
            )
          })
        );
      }

      values = next;
    }

    yield* options.preflight;

    return { value: values[0]!, plan };
  });
}

function reductionGroup<Value>(
  values: readonly Value[],
  offset: number,
  context: ReductionContext,
  limits: ContextReductionLimits,
  encode: (value: Value) => unknown,
  fits?: (values: readonly Value[], context: ReductionContext) => boolean
) {
  const group: Value[] = [];

  while (offset < values.length && group.length < limits.maxFanout) {
    const value = values[offset]!;
    const candidate = [...group, value];

    if (
      serializedBytes({ ...context, values: candidate.map(encode) }) > limits.maxReductionBytes ||
      (fits && !fits(candidate, context))
    )
      break;

    group.push(value);
    offset++;
  }

  if (!group.length)
    throw new StudyError('not_enough', 'A document result cannot fit the reduction budget');

  return group;
}
