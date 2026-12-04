export interface StudyOptions {
  /** A SQLite path, or `:memory:` for a private database. */
  readonly databasePath: string;
  readonly allowedOrigins: readonly string[];
  readonly reconciliationMs: number;
  readonly heartbeatMs: number;
}

export const STUDY_OPTIONS = Symbol('STUDY_OPTIONS');

export const desktopOrigins = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:5173'
] as const;

export function studyOptions(
  options: Partial<StudyOptions> & Pick<StudyOptions, 'databasePath'>
): StudyOptions {
  const reconciliationMs = options.reconciliationMs ?? 1_000;
  const heartbeatMs = options.heartbeatMs ?? 10_000;

  if (!Number.isFinite(reconciliationMs) || reconciliationMs < 10 || reconciliationMs > 60_000)
    throw new RangeError('reconciliationMs must be between 10 and 60000');

  if (!Number.isFinite(heartbeatMs) || heartbeatMs < 10 || heartbeatMs > 10_000)
    throw new RangeError('heartbeatMs must be between 10 and 10000');

  return {
    databasePath: options.databasePath,
    allowedOrigins: options.allowedOrigins ?? desktopOrigins,
    reconciliationMs,
    heartbeatMs
  };
}
