/**
 * The app the journeys run against: the folder `bun run --cwd apps/<app> e2e` starts in.
 * The config records it before workers start, so every worker resolves the same app.
 */
import { optionalEnvironment, setEnvironment } from '@study/env';

export const appUnderTest = optionalEnvironment('STUDY_E2E_APP') ?? process.cwd();

setEnvironment('STUDY_E2E_APP', appUnderTest);

if (!(await Bun.file(`${appUnderTest}/backend.ts`).exists()))
  throw new Error(`Run journeys from an app, such as apps/desktop, not ${appUnderTest}`);
