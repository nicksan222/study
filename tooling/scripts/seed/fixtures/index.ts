import { createLooseShorts } from '../harnesses/index.ts';
import type { SeedHarness } from '../harnesses/index.ts';
import { createGeneralChats } from './chats.ts';
import { createBiology } from './projects/biology/index.ts';
import { createComputerScience } from './projects/computer-science/index.ts';
import { createEnvironment } from './projects/environment/index.ts';
import { createHistory } from './projects/history/index.ts';
import { createStatistics } from './projects/statistics/index.ts';
import { spacedPractice } from './shorts/study-habits.ts';

/** Add a creator here; the reset and persistence harnesses need no changes. */
export const demoProjects = [
  createBiology,
  createStatistics,
  createHistory,
  createComputerScience,
  createEnvironment,
  createGeneralChats,
  (seed: SeedHarness) => createLooseShorts(seed, spacedPractice)
];
