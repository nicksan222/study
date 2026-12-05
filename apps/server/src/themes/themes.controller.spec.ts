import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { ThemesController } from './themes.controller.ts';
import { ThemesModule } from './themes.module.ts';

test('clearing the theme selection leaves the theme available', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(), ThemesModule]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const controller = module.get(ThemesController);
  const theme = { version: 1, id: 'reading', name: 'Reading' };

  controller.importTheme({ json: JSON.stringify(theme) });
  controller.select({ id: theme.id });
  expect(controller.selectedTheme()).toBe(theme.id);

  controller.select({ id: null });

  expect(controller.selectedTheme()).toBeNull();
  expect(controller.list({ limit: 100 }).items).toContainEqual({ ...theme, builtin: false });
});
