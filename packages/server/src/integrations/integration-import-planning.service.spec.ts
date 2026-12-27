import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { previewIntegrationInputSchema } from './dto/integration-inputs.dto.ts';
import { IntegrationImportPlanningService } from './integration-import-planning.service.ts';

test('prepares an Obsidian import and preserves provider validation failures', async () => {
  const module = await Test.createTestingModule({
    providers: [IntegrationImportPlanningService]
  }).compile();

  onTestFinished(() => module.close());

  const planning = module.get(IntegrationImportPlanningService);
  const content = '# Cell cycles\n\nCells divide during mitosis.';
  const input = previewIntegrationInputSchema.parse({
    providerId: 'obsidian',
    sourceKey: ' Biology ',
    files: [{ path: 'Cell cycles.md', content: new TextEncoder().encode(content).toBase64() }]
  });

  expect(planning.preview(input)).toMatchObject({
    providerId: 'obsidian',
    sourceKey: 'Biology',
    plan: { notes: [{ key: 'Cell cycles.md', text: 'Cells divide during mitosis.' }], warnings: [] }
  });
  expect(previewIntegrationInputSchema.safeParse({ ...input, sourceKey: ' ' }).success).toBe(false);
  expect(() =>
    planning.preview({ ...input, files: [{ path: 'Invalid.md', content: '/w==' }] })
  ).toThrow(expect.objectContaining({ kind: 'invalid_input', message: 'Invalid UTF-8 note' }));
});
