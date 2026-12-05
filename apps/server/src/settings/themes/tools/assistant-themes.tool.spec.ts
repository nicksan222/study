import { AiModule } from '@nestjs/ai';
import { callTool, FakeModel } from '@nestjs/ai/testing';
import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../../test/testing/database-testing.module.ts';
import { ThemesModule } from '../themes.module.ts';

test('discovers and invokes theme tools from the Themes module', async () => {
  const module = await Test.createTestingModule({
    imports: [
      AiModule.forRoot({ models: { default: new FakeModel() } }),
      DatabaseTestingModule.forRoot(),
      ThemesModule
    ]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const theme = { version: 1, id: 'reading', name: 'Reading', colors: { primary: '#345678' } };

  await expect(callTool(module, 'save_theme', theme)).resolves.toStrictEqual(theme);
  await expect(callTool(module, 'read_theme', { id: theme.id })).resolves.toStrictEqual(theme);
});
