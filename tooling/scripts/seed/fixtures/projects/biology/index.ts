import { assetFile, document, paragraph, textFile } from '#tooling/seed/builders/content';
import { anaphase, sodiumPump } from '#tooling/seed/fixtures/shorts/biology';
import { createProject, createShorts, createSource } from '#tooling/seed/harnesses/index';
import type { SeedHarness } from '#tooling/seed/harnesses/index';

import { createBiologyMaterials } from './materials.ts';
import { createMitosisMaterials } from './mitosis.ts';
import { createBiologyNotes } from './notes.ts';
import { createBiologyPages } from './pages.ts';

export function createBiology(seed: SeedHarness) {
  const project = createProject(seed, { name: 'Cell Biology', color: 'green', examInDays: 14 });
  const sources = {
    cell: createSource(
      project,
      textFile(new URL('../../files/organelles-and-protein-trafficking.txt', import.meta.url))
    ),
    transport: createSource(
      project,
      textFile(new URL('../../files/membrane-transport.txt', import.meta.url))
    ),
    diagram: createSource(
      project,
      assetFile(
        new URL('../../files/membrane.svg', import.meta.url),
        document([
          paragraph(
            'A membrane channel permits selective transport down an electrochemical gradient.'
          )
        ])
      )
    )
  };
  const pages = createBiologyPages(project);
  const materials = createBiologyMaterials(project);

  createBiologyNotes(project, { ...sources, ...pages, ...materials });

  const { metaphase } = createMitosisMaterials(project);

  createShorts(project, sodiumPump, { sources: [sources.transport] });
  createShorts(project, anaphase, { sources: [metaphase], pictures: [metaphase] });
}
