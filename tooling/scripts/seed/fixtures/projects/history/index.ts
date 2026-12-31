import { textFile } from '#tooling/seed/builders/content';
import { nineteenthCentury } from '#tooling/seed/fixtures/shorts/history';
import { createProject, createShorts, createSource } from '#tooling/seed/harnesses/index';
import type { SeedHarness } from '#tooling/seed/harnesses/index';

import { createHistoryMaterials } from './materials.ts';
import { createHistoryNotes } from './notes.ts';
import { createHistoryPages } from './pages.ts';

export function createHistory(seed: SeedHarness) {
  const project = createProject(seed, {
    name: 'Storia contemporanea',
    color: 'orange',
    examInDays: 28
  });
  const sources = {
    industry: createSource(
      project,
      textFile(new URL('../../files/rivoluzione-industriale.txt', import.meta.url))
    ),
    europe: createSource(
      project,
      textFile(new URL('../../files/europa-ottocento.txt', import.meta.url))
    ),
    timeline: createSource(project, textFile(new URL('../../files/timeline.json', import.meta.url)))
  };
  const pages = createHistoryPages(project);
  const materials = createHistoryMaterials(project);

  createHistoryNotes(project, { ...sources, ...pages, ...materials });

  createShorts(project, nineteenthCentury, { sources: [sources.timeline, sources.industry] });
}
