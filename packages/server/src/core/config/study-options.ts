import type { LogLevel } from '@nestjs/common';
import { ConfigModule, getConfigToken, registerAs } from '@nestjs/config';
import { optionalEnvironment } from '@study/env';
import { z } from 'zod';

import { StudyError } from '../../api/errors.ts';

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

const namespace = 'study';

export const STUDY_OPTIONS = getConfigToken(namespace);

/** Register the validated application options in Nest's configuration namespace. */
export function studyConfig(options: StudyOptionsInput) {
  return ConfigModule.forRoot({
    isGlobal: true,
    ignoreEnvFile: true,
    load: [
      registerAs(namespace, () =>
        studyOptions(options, {
          STUDY_DATABASE: optionalEnvironment('STUDY_DATABASE'),
          STUDY_MODEL_UPDATE_NOTICES: optionalEnvironment('STUDY_MODEL_UPDATE_NOTICES')
        })
      )
    ]
  });
}

/** Explicit options win over the environment; a value out of range is a `RangeError`. */
export function studyOptions(
  options: StudyOptionsInput,
  environment: Record<string, unknown> = {}
): StudyOptions {
  const validated = environmentSchema.safeParse(environment);

  if (!validated.success)
    throw new StudyError('invalid_input', 'Invalid Study environment', { cause: validated.error });

  const { STUDY_DATABASE, STUDY_MODEL_UPDATE_NOTICES } = validated.data;
  const parsed = studyOptionsSchema.safeParse({
    databasePath: STUDY_DATABASE,
    modelUpdateNotices:
      STUDY_MODEL_UPDATE_NOTICES === undefined ? undefined : STUDY_MODEL_UPDATE_NOTICES !== '0',
    ...Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined))
  });

  if (!parsed.success)
    throw new RangeError(parsed.error.issues[0]?.message, { cause: parsed.error });

  return parsed.data;
}

/** Preserve Study's defaults unless the operator supplies Nest's own log-level setting. */
export function serverLogLevels(): LogLevel[] | undefined {
  return optionalEnvironment('NEST_LOG_LEVEL')?.trim()
    ? undefined
    : ['log', 'warn', 'error', 'fatal'];
}
