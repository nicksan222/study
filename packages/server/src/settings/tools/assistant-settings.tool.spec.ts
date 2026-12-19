import { callTool } from '@nestjs/ai/testing';
import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { AppModule } from '#app';
import { BunModule } from '#bun';

import { AssistantSettingsTools, SettingsModule } from '../settings.module.ts';
import { SettingsService } from '../settings.service.ts';

test('reads and updates saved review preferences through the native tool registry', async () => {
  const module = await Test.createTestingModule({
    imports: [AppModule.forRoot({ databasePath: ':memory:' }, BunModule)]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const feature = module.select(SettingsModule);
  const settings = feature.get(SettingsService, { strict: true });

  expect(feature.get(AssistantSettingsTools, { strict: true })).toBeInstanceOf(
    AssistantSettingsTools
  );
  await expect(callTool(module, 'read_settings', {})).resolves.toMatchObject({
    review: { newCardsPerDay: 20 }
  });
  await expect(callTool(module, 'update_review_settings', { newCardsPerDay: 12 })).resolves.toEqual(
    {
      newCardsPerDay: 12
    }
  );
  expect(await settings.reviewSettings()).toEqual({ newCardsPerDay: 12 });
  await expect(
    callTool(module, 'update_review_settings', { newCardsPerDay: -1 })
  ).rejects.toThrow();
  expect(await settings.reviewSettings()).toEqual({ newCardsPerDay: 12 });
});
