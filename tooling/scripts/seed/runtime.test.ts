import { createTestApp } from '@study/server/testing';
import { test } from '@study/testing';

import { seedDatabase } from './seed.ts';

test.unit.stable(
  'seeded coursework opens through the real application',
  async ({ temporaryDirectory, expect }) => {
    await using directory = await temporaryDirectory();
    const databasePath = `${directory.path}/study.sqlite`;

    await seedDatabase(databasePath);

    const app = await createTestApp({ databasePath });
    const { client } = app;

    try {
      const sources = await client.sources.list({ limit: 100 });

      expect(sources.items).toHaveLength(28);

      for (const source of sources.items) {
        const exported = await client.sources.sourceExport({ id: source.id });
        const extraction = await client.sources.currentExtraction({ id: source.id });

        expect(exported.bytes.length).toBeGreaterThan(0);

        if (source.kind === 'other' || source.kind === 'archive') expect(extraction).toBeNull();
        else expect(extraction?.document.blocks.length).toBeGreaterThan(0);

        expect(source.createdAt).toBeLessThan(BigInt(Math.floor(Date.now() / 1000)));
      }

      const projects = await client.projects.list({ limit: 100 });

      expect(projects.items).toHaveLength(5);

      for (const project of projects.items) {
        const notes = await client.notes.list({ limit: 100, project: project.id });
        const expected = project.name === 'Cell Biology' ? 11 : 10;

        expect(notes.items).toHaveLength(expected);
        expect(new Set(notes.items.map((note) => note.title)).size).toBe(expected);

        if (project.name === 'Cell Biology') {
          const notebook = notes.items.find((note) => note.title === 'Protein trafficking');

          expect(notebook).toBeDefined();

          const body = await client.notes.body({ noteId: notebook!.id });

          expect(body.text).toBe('Trace a secreted protein through the cell.');
        }
      }

      const pages = await client.pages.list({ limit: 100, archived: false });

      expect(pages.items).toHaveLength(11);

      for (const page of pages.items) {
        const detail = await client.pages.get({ id: page.id });

        expect(detail.version?.document.blocks.length).toBeGreaterThan(0);
        expect(detail.projectIds).toHaveLength(1);
      }

      const materials = await client.materials.list({ limit: 100, archived: false });

      expect(materials.items).toHaveLength(10);

      for (const material of materials.items) {
        const detail = await client.materials.get({ id: material.id });

        expect(detail.version.status).toBe('published');
        expect(detail.projectIds).toHaveLength(1);
      }
    } finally {
      await app.close();
    }
  }
);
