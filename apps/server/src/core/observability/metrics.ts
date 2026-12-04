const safeKeys = [
  'operation',
  'requestId',
  'executionId',
  'activity',
  'attempt',
  'entity',
  'entityId',
  'causationId',
  'durationMs',
  'errorKind'
] as const;

type SafeKey = (typeof safeKeys)[number];

/** Diagnostic metadata restricted to identifiers and measurements; content never leaves the process. */
export type SafeMetadata = Partial<Record<SafeKey, string | number>>;

export function safeMetadata(metadata: Record<string, unknown>): SafeMetadata {
  const safe: SafeMetadata = {};

  for (const key of safeKeys) {
    const value = metadata[key];

    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)))
      safe[key] = value;
  }

  return safe;
}
