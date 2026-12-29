import { createLooseShorts } from '../harnesses/index.ts';
import type { SeedHarness } from '../harnesses/index.ts';
import { createBiology } from './projects/biology.ts';
import { createComputerScience } from './projects/computer-science.ts';
import { createEnvironment } from './projects/environment.ts';
import { createHistory } from './projects/history.ts';
import { createStatistics } from './projects/statistics.ts';
import { spacedPractice } from './shorts/study-habits.ts';

/** Add a creator here; the reset and persistence harnesses need no changes. */
export const demoProjects = [
  createBiology,
  createStatistics,
  createHistory,
  createComputerScience,
  createEnvironment,
  (seed: SeedHarness) => createLooseShorts(seed, spacedPractice)
];
