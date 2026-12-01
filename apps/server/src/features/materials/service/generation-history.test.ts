import { test } from '@study/testing';

import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { deletionDocument } from '#testing/material-deletion';
import { acceptHistory } from '#testing/material-history';
import { pageTransformFixture } from '#testing/page-transform';

test.server.stable(
  'generation history selects only published matching material in the project with overlapping inputs',
  async ({ databases, expect }) => {
    const f = await pageTransformFixture(databases);

    try {
      const materials = await f.use(Materials);
      const projects = await f.use(Projects);
      const pages = await f.use(Pages);
      const project = await projects.createProject({ name: 'Biology' });
      const other = await projects.createProject({ name: 'Private other project' });
      const page = await pages.create({
        createKey: crypto.randomUUID(),
        projectId: project.id,
        title: 'Cells',
        inputs: [],
        citations: [],
        document: deletionDocument('ATP carries energy in cells.')
      });
      const inputs = [{ kind: 'page' as const, versionId: page.version!.id }];
      const save = (
        title: string,
        projectId: typeof project.id,
        publish: boolean,
        overlap = true
      ) =>
        materials.create({
          title,
          projectId,
          publish,
          inputs: overlap ? inputs : [],
          content: { kind: 'flashcards', cards: [{ front: title, back: 'Answer' }] }
        });
      const retained = await save('ATP', project.id, true);

      await save('Draft', project.id, false);
      await save('Different inputs', project.id, true, false);
      await pages.attachProject({ pageId: page.id, projectId: other.id });
      await save('Other project', other.id, true);
      await materials.create({
        title: 'Different exercise kind',
        projectId: project.id,
        publish: true,
        inputs,
        content: {
          kind: 'quiz',
          questions: [
            {
              kind: 'open',
              prompt: 'Other kind',
              referenceAnswer: 'ATP',
              explanation: 'Answer'
            }
          ]
        }
      });
      const request = await materials.requestMaterialGeneration({
        projectId: project.id,
        title: 'Fresh cards',
        kind: 'flashcards',
        inputs
      });
      const history = await materials.materialGenerationHistory({ requestId: request.id });

      expect(history.items.map(({ prompt }) => prompt)).toEqual(['ATP']);
      expect(history.items[0]?.versionId).toBe(retained.version.id);
      expect(history.limited).toBe(false);
      await materials.createVersion({
        materialId: retained.id,
        publish: true,
        inputs,
        content: { kind: 'flashcards', cards: [{ front: 'ADP', back: 'Updated exercise' }] }
      });
      const latest = await materials.materialGenerationHistory({ requestId: request.id });

      expect(latest.items.map(({ prompt }) => prompt)).toEqual(['ADP']);
      const snapshot = { versions: [retained.version.id], limited: false };
      const captured = await materials.materialGenerationHistory({
        requestId: request.id,
        snapshot
      });

      expect(captured.items.map(({ prompt }) => prompt)).toEqual(['ATP']);
      await acceptHistory(f, retained.id, 'comparison-retirement');
      const retired = await materials.materialGenerationHistory({
        requestId: request.id,
        snapshot
      });

      expect(retired).toEqual({ items: [], limited: true });
      await materials.create({
        title: 'Large old deck',
        projectId: project.id,
        publish: true,
        inputs,
        content: {
          kind: 'flashcards',
          cards: Array.from({ length: 101 }, (_, index) => ({
            front: `Earlier exercise ${index}`,
            back: 'Answer'
          }))
        }
      });
      const bounded = await materials.materialGenerationHistory({ requestId: request.id });

      expect(bounded.items).toHaveLength(100);
      expect(bounded.limited).toBe(true);
      await materials.create({
        title: 'Long Unicode prompts',
        projectId: project.id,
        publish: true,
        inputs,
        content: {
          kind: 'flashcards',
          cards: Array.from({ length: 30 }, (_, index) => ({
            front: `${'学'.repeat(300)}${index}`,
            back: 'Answer'
          }))
        }
      });
      const bytes = await materials.materialGenerationHistory({ requestId: request.id });

      expect(
        new TextEncoder().encode(
          JSON.stringify(bytes.items.map(({ prompt, key }) => ({ prompt, key })))
        ).length
      ).toBeLessThan(24000);
      expect(bytes.limited).toBe(true);
      await materials.cancelMaterialGeneration({ requestId: request.id });
      await expect(
        materials.materialGenerationHistory({ requestId: request.id })
      ).rejects.toMatchObject({ kind: 'cancelled' });
    } finally {
      await f.close();
    }
  }
);
