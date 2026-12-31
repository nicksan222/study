import { textFile } from '#tooling/seed/builders/content';
import { transactions } from '#tooling/seed/fixtures/shorts/computer-science';
import { createProject, createShorts, createSource } from '#tooling/seed/harnesses/index';
import type { SeedHarness } from '#tooling/seed/harnesses/index';

import { createComputerScienceMaterials } from './materials.ts';
import { createComputerScienceNotes } from './notes.ts';
import { createComputerSciencePages } from './pages.ts';

export function createComputerScience(seed: SeedHarness) {
  const project = createProject(seed, {
    name: 'Computer Science',
    color: 'violet',
    examInDays: 35
  });
  const sources = {
    relational: createSource(
      project,
      textFile(new URL('../../files/relational-data.md', import.meta.url))
    ),
    indexing: createSource(project, textFile(new URL('../../files/indexing.sql', import.meta.url))),
    transactions: createSource(
      project,
      textFile(new URL('../../files/transactions.ts', import.meta.url))
    )
  };
  const pages = createComputerSciencePages(project);
  const materials = createComputerScienceMaterials(project);

  createComputerScienceNotes(project, { ...sources, ...pages, ...materials });

  createShorts(project, transactions, { sources: [sources.transactions] });
}
