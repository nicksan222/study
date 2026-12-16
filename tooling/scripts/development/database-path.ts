/** Shared default for the browser development runtime and destructive seed command. */
import { optionalEnvironment } from '@study/env';

export function developmentDatabasePath() {
  return (
    optionalEnvironment('STUDY_DATABASE') ??
    Bun.fileURLToPath(new URL('../../../target/web/study.sqlite', import.meta.url))
  );
}
