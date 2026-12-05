import { Test } from '@nestjs/testing';
import { AgentRule, Language } from '@study/contracts';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { CapturedSourcesTool } from '../../../core/ai/tools/captured-sources-tool.service.ts';
import { PageTransformAgent } from './page-transform.agent.ts';

test('asks for the configured language and limits the model to captured sources', async () => {
  const module = await Test.createTestingModule({ providers: [PageTransformAgent] }).compile();

  onTestFinished(() => module.close());
  const agent = module.get(PageTransformAgent);

  expect(agent.instructions(Language.ITALIAN)).toContain('Write in Italian');
  expect(agent.instructions(Language.ENGLISH)).toContain('Write in English');
  expect(agent.instructions(Language.ENGLISH)).toContain('No external research');
  expect(agent.rules).toEqual([AgentRule.Pages.key]);
  expect(agent.tools).toEqual([CapturedSourcesTool]);
});
