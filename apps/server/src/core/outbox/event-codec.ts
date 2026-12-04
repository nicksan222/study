import { StudyError, workflowEventSchema } from '@study/contracts';
import type { WorkflowEvent } from '@study/contracts';
import type { z } from 'zod';

/** Plain JSON form of an event: every bigint field is a decimal string. */
export type EncodedEvent = Record<string, unknown>;

interface Def {
  readonly type: string;
  readonly shape?: Record<string, z.ZodType>;
  readonly innerType?: z.ZodType;
  readonly element?: z.ZodType;
  readonly valueType?: z.ZodType;
  readonly in?: z.ZodType;
  readonly options?: readonly z.ZodType[];
  readonly getter?: () => z.ZodType;
}

const defOf = (schema: z.ZodType): Def => (schema as unknown as { _zod: { def: Def } })._zod.def;

/** Turns decimal strings back into bigints wherever the schema declares a bigint. */
function revive(schema: z.ZodType, value: unknown): unknown {
  const def = defOf(schema);

  switch (def.type) {
    case 'bigint':
      return typeof value === 'string' && /^-?\d+$/.test(value) ? BigInt(value) : value;
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
      return value === undefined || value === null ? value : revive(def.innerType!, value);
    case 'pipe':
      return revive(def.in!, value);
    case 'lazy':
      return revive(def.getter!(), value);
    case 'array':
      return Array.isArray(value) ? value.map((item) => revive(def.element!, item)) : value;
    case 'record':
      return isRecord(value)
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(def.valueType!, v)]))
        : value;
    case 'object':
      return isRecord(value)
        ? Object.fromEntries(
            Object.entries(value).map(([k, v]) => [k, def.shape![k] ? revive(def.shape![k], v) : v])
          )
        : value;
    case 'union':
      return reviveUnion(def.options!, value);
    default:
      return value;
  }
}

/** Picks the first option the revived value satisfies; discriminated unions match on their literal. */
function reviveUnion(options: readonly z.ZodType[], value: unknown): unknown {
  for (const option of options) {
    const candidate = revive(option, value);

    if (option.safeParse(candidate).success) return candidate;
  }

  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validates an event and returns its JSON-safe form. */
export function encodeEvent(event: WorkflowEvent): EncodedEvent {
  const parsed = workflowEventSchema.safeParse(event);

  if (!parsed.success)
    throw new StudyError('invalid_input', 'Workflow event is invalid', { cause: parsed.error });

  return JSON.parse(
    JSON.stringify(parsed.data, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  ) as EncodedEvent;
}

/** Input of a workflow started by `@StartsOn`. */
export interface OutboxInput {
  readonly event: EncodedEvent;
}

/** The validated event that started an outbox-triggered workflow. */
export function eventOf(input: OutboxInput): WorkflowEvent {
  return decodeEvent(input.event);
}

/** Restores and validates an event read from storage or a workflow input. */
export function decodeEvent(value: unknown): WorkflowEvent {
  const parsed = workflowEventSchema.safeParse(revive(workflowEventSchema, value));

  if (!parsed.success)
    throw new StudyError('invalid_input', 'Stored workflow event is invalid', { cause: parsed.error });

  return parsed.data;
}
