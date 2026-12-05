import { z } from 'zod';

import { ZodValidationPipe } from '../validation/zod-validation.pipe.ts';

const desktopOrigins = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:5173'
] as const;

/** The process environment the server reads; every variable is optional when options supply it. */
const environmentSchema = z.object({
  STUDY_DATABASE: z.string().min(1).optional(),
  /** `0` turns off notices about newer models. */
  STUDY_MODEL_UPDATE_NOTICES: z.enum(['0', '1']).optional()
});

export type StudyEnvironment = z.output<typeof environmentSchema>;

const studyOptionsSchema = z.object({
  /** A SQLite path, or `:memory:` for a private database. */
  databasePath: z
    .string({ error: 'STUDY_DATABASE is required' })
    .min(1, 'STUDY_DATABASE is required'),
  allowedOrigins: z
    .array(z.string())
    .readonly()
    .default([...desktopOrigins]),
  reconciliationMs: z
    .number()
    .min(10, 'reconciliationMs must be between 10 and 60000')
    .max(60_000, 'reconciliationMs must be between 10 and 60000')
    .default(1_000),
  modelUpdateNotices: z.boolean().default(true)
});

export type StudyOptions = z.output<typeof studyOptionsSchema>;

export type StudyOptionsInput = Partial<z.input<typeof studyOptionsSchema>>;

export const STUDY_OPTIONS = Symbol('STUDY_OPTIONS');

/** Explicit options win over the environment; a value out of range is a `RangeError`. */
export function studyOptions(
  options: StudyOptionsInput,
  environment: StudyEnvironment = {}
): StudyOptions {
  const parsed = studyOptionsSchema.safeParse({
    databasePath: environment.STUDY_DATABASE,
    modelUpdateNotices:
      environment.STUDY_MODEL_UPDATE_NOTICES === undefined
        ? undefined
        : environment.STUDY_MODEL_UPDATE_NOTICES !== '0',
    ...Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined))
  });

  if (!parsed.success)
    throw new RangeError(parsed.error.issues[0]?.message, { cause: parsed.error });

  return parsed.data;
}

const environmentValidation = new ZodValidationPipe(environmentSchema, 'Invalid Study environment');

/** `@nestjs/config` validation: only the variables Study reads are served. */
export function validateEnvironment(environment: Record<string, unknown>): StudyEnvironment {
  return environmentValidation.transform(environment);
}

/** The OS directory for transient server files. */
export function temporaryRoot(): string {
  return Bun.env.TMPDIR ?? Bun.env.TEMP ?? Bun.env.TMP ?? '/tmp';
}
