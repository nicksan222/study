import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import type { Variable } from '@study/env';
import { z } from 'zod';

import { StudyError } from '#api/errors';

const desktopOrigins = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:5173'
] as const;

/** The host environment the server reads; every variable is optional when options supply it. */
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
  modelUpdateNotices: z.boolean().default(true),
  /**
   * Loads SQL statements that fill a library the first time it ever starts, such as the sample
   * coursework of a preview deployment. Omitted, a new library starts empty.
   */
  sampleLibrary: z.custom<() => Promise<readonly string[]>>().optional(),
  /**
   * Public OAuth client ids of library sync providers, by provider id. Each wins over the
   * catalogued variable its provider declares; a provider with neither is off.
   */
  syncClients: z.record(z.string(), z.string().min(1)).readonly().default({}),
  /**
   * Client secrets of library sync providers that issue installed apps one, by provider id. Each
   * wins over the catalogued variable its provider declares; without either none is sent.
   */
  syncClientSecrets: z.record(z.string(), z.string().min(1)).readonly().default({})
});

export type StudyOptions = z.output<typeof studyOptionsSchema>;

export type StudyOptionsInput = Partial<z.input<typeof studyOptionsSchema>>;

export const STUDY_OPTIONS = Symbol('STUDY_OPTIONS');

/**
 * Host port, optional: the catalogued environment variables, as a record of names to raw values,
 * that supply the options the caller leaves unset and the settings features declare by name.
 */
export const STUDY_ENVIRONMENT = Symbol('STUDY_ENVIRONMENT');

/** A variable of the `@study/env` catalog, which a feature can declare by name. */
export type EnvironmentVariable = Variable;

/** What `STUDY_ENVIRONMENT` holds. */
export type StudyEnvironment = Partial<Record<Variable, string>>;

@Module({})
class StudyConfigModule {}

/** Provide the validated application options to every module. */
export function studyConfig(options: StudyOptionsInput): DynamicModule {
  return {
    module: StudyConfigModule,
    global: true,
    providers: [
      {
        provide: STUDY_OPTIONS,
        useFactory: (environment?: Record<string, unknown>) => studyOptions(options, environment),
        inject: [{ token: STUDY_ENVIRONMENT, optional: true }]
      }
    ],
    exports: [STUDY_OPTIONS]
  };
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
