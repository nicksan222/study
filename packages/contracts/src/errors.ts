import { z } from 'zod';

export const errorKinds = [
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

export const failureSchema = z.object({
  kind: errorKindSchema,
  resource: failureResourceSchema.optional(),
  message: z.string(),
  retryAfterMs: z.number().nullable()
});

export type Failure = z.infer<typeof failureSchema>;

/** Encode only public failure fields, including non-enumerable Error.message. */
export function encodeFailure(failure: Failure): Failure {
  return failureSchema.parse({
    kind: failure.kind,
    ...(failure.resource ? { resource: failure.resource } : {}),
    message: failure.message,
    retryAfterMs: failure.retryAfterMs
  });
}

export function isFailure(value: unknown): value is Failure {
  return failureSchema.safeParse(value).success;
}

export class StudyError extends Error {
  readonly kind: ErrorKind;
  readonly retryAfterMs: number | null;
  declare readonly resource?: FailureResource;

  constructor(
    kind: ErrorKind,
    message: string,
    options?: { cause?: unknown; retryAfterMs?: number | null; resource?: FailureResource }
  ) {
    super(message, { cause: options?.cause });

    if (options?.resource) this.resource = options.resource;

    this.name = 'StudyError';
    this.kind = kind;
    this.retryAfterMs = options?.retryAfterMs ?? null;
  }
}

export function isRetryable(kind: ErrorKind): boolean {
  return kind === 'transient' || kind === 'rate_limited';
}

export function needsSetup(kind: ErrorKind): kind is 'auth' | 'config' | 'model_unavailable' {
  return kind === 'auth' || kind === 'config' || kind === 'model_unavailable';
}
