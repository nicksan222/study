import { textFile } from '#tooling/seed/builders/content';
import { errorTypes, pValueMyth } from '#tooling/seed/fixtures/shorts/statistics';
import { createProject, createShorts, createSource } from '#tooling/seed/harnesses/index';
import type { SeedHarness } from '#tooling/seed/harnesses/index';

import { createStatisticsMaterials } from './materials.ts';
import { createStatisticsNotes } from './notes.ts';
import { createStatisticsPages } from './pages.ts';

export function createStatistics(seed: SeedHarness) {
  const project = createProject(seed, { name: 'Statistics', color: 'blue', examInDays: 21 });
  const sources = {
    sampling: createSource(
      project,
      textFile(new URL('../../files/sampling-and-uncertainty.txt', import.meta.url))
    ),
    testing: createSource(
      project,
      textFile(new URL('../../files/hypothesis-testing.txt', import.meta.url))
    ),
    measurements: createSource(
      project,
      textFile(new URL('../../files/measurements.csv', import.meta.url))
    )
  };
  const pages = createStatisticsPages(project);
  const materials = createStatisticsMaterials(project);

  createStatisticsNotes(project, { ...sources, ...pages, ...materials });

  createShorts(project, pValueMyth, { sources: [sources.testing] });
  createShorts(project, errorTypes, { sources: [sources.testing] });
}
