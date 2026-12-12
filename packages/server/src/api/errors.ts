import { z } from 'zod';

const errorKinds = [
  'auth',
  'cancelled',
  'config',
  'internal',
  'invalid_input',
  'model_unavailable',
  'not_enough',
  'not_found',
  'rate_limited',
  'transient',
  'unsupported'
] as const;

export const errorKindSchema = z.enum(errorKinds);

export type ErrorKind = z.infer<typeof errorKindSchema>;

const failureResourceSchema = z.enum(['ai_capacity', 'note_practice_evidence']);

type FailureResource = z.infer<typeof failureResourceSchema>;

const reasonSegmentSchema = z.string().regex(/^[a-z][a-z0-9_-]*$/);

export const failureReasonSchema = z.templateLiteral([
  reasonSegmentSchema,
  '.',
  reasonSegmentSchema
]);

export const failureSchema = z.object({
  kind: errorKindSchema,
  resource: failureResourceSchema.optional(),
  reason: failureReasonSchema.optional(),
  message: z.string(),
  retryAfterMs: z.number().nullable()
});

export type Failure = z.infer<typeof failureSchema>;

/** Encode only public failure fields, including non-enumerable Error.message. */
export function encodeFailure(failure: Failure): Failure {
  return failureSchema.parse({
    kind: failure.kind,
    ...(failure.resource ? { resource: failure.resource } : {}),
    ...(failure.reason ? { reason: failure.reason } : {}),
    message: failure.message,
    retryAfterMs: failure.retryAfterMs
  });
}

export function isFailure(value: unknown): value is Failure {
  return failureSchema.safeParse(value).success;
}

export interface StudyErrorOptions {
  cause?: unknown;
  retryAfterMs?: number | null;
  resource?: FailureResource;
  reason?: Failure['reason'];
}

export class StudyError extends Error {
  readonly kind: ErrorKind;
  readonly retryAfterMs: number | null;
  declare readonly resource?: FailureResource;
  declare readonly reason?: Failure['reason'];

  constructor(kind: ErrorKind, message: string, options?: StudyErrorOptions) {
    super(message, { cause: options?.cause });

    if (options?.resource) this.resource = options.resource;

    if (options?.reason) this.reason = options.reason;

    this.name = 'StudyError';
    this.kind = kind;
    this.retryAfterMs = options?.retryAfterMs ?? null;
  }
}

/** Restore a decoded failure with its public fields and the local rejection as its cause. */
export function asStudyError(failure: Failure, cause?: unknown): StudyError {
  if (failure instanceof StudyError) return failure;

  return new StudyError(failure.kind, failure.message, {
    cause,
    retryAfterMs: failure.retryAfterMs,
    resource: failure.resource,
    reason: failure.reason
  });
}

export function isRetryable(kind: ErrorKind): boolean {
  return kind === 'transient' || kind === 'rate_limited';
}
