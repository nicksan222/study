import { textFile } from '#tooling/seed/builders/content';
import { carbonJourney, unwritten } from '#tooling/seed/fixtures/shorts/environment';
import { createProject, createShorts, createSource } from '#tooling/seed/harnesses/index';
import type { SeedHarness } from '#tooling/seed/harnesses/index';

import { createEnvironmentMaterials } from './materials.ts';
import { createEnvironmentNotes } from './notes.ts';
import { createEnvironmentPages } from './pages.ts';

export function createEnvironment(seed: SeedHarness) {
  const project = createProject(seed, {
    name: 'Environmental Science',
    color: 'teal',
    examInDays: 42
  });
  const sources = {
    carbon: createSource(
      project,
      textFile(new URL('../../files/carbon-cycle.md', import.meta.url))
    ),
    survey: createSource(
      project,
      textFile(new URL('../../files/ecosystem-survey.csv', import.meta.url))
    ),
    energy: createSource(
      project,
      textFile(new URL('../../files/energy-budget.json', import.meta.url))
    )
  };
  const pages = createEnvironmentPages(project);
  const materials = createEnvironmentMaterials(project);

  createEnvironmentNotes(project, { ...sources, ...pages, ...materials });

  createShorts(project, carbonJourney, { sources: [sources.carbon] });
  createShorts(project, unwritten, { sources: [sources.survey] });
}
