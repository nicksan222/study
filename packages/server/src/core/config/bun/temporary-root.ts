/** The OS directory for transient server files. */
import { optionalEnvironment } from '@study/env';

export function temporaryRoot(): string {
  return (
    optionalEnvironment('TMPDIR') ??
    optionalEnvironment('TEMP') ??
    optionalEnvironment('TMP') ??
    '/tmp'
  );
}
