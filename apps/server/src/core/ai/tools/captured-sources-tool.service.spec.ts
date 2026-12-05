import { AiModule } from '@nestjs/ai';
import { callTool, FakeModel } from '@nestjs/ai/testing';
import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { CapturedSourcesTool } from './captured-sources-tool.service.ts';

test('exposes captured passages only to a caller that supplies a source search', async () => {
  const module = await Test.createTestingModule({
    imports: [AiModule.forRoot({ models: { default: new FakeModel() } })],
    providers: [CapturedSourcesTool]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const sources = [{ id: '1', name: 'Cell cycles', text: 'Cells divide during mitosis.' }];

  await expect(callTool(module, 'sources', { query: 'mitosis' })).rejects.toMatchObject({
    cause: { kind: 'not_found' }
  });
  await expect(
    callTool(
      module,
      'sources',
      { query: 'mitosis' },
      {
        caller: { request: { searchSources: () => sources } }
      }
    )
  ).resolves.toEqual(sources);
});
