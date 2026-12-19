import type { LogLevel } from '@nestjs/common';
import { optionalEnvironment } from '@study/env';

/** Preserve Study's defaults unless the operator supplies Nest's own log-level setting. */
export function serverLogLevels(): LogLevel[] | undefined {
  return optionalEnvironment('NEST_LOG_LEVEL')?.trim()
    ? undefined
    : ['log', 'warn', 'error', 'fatal'];
}
