import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { createTestApp } from '../../../test/testing/create-test-app.ts';
import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { StudyError } from '../../api/errors.ts';
import { themeFailureSchema } from './support/theme-failure.shared.ts';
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

test('procedures are served over RPC with typed failures', async () => {
  await using app = await createTestApp();
  const { client } = app;

  await expect(client.themes.importTheme({ json: '{}' })).rejects.toMatchObject({
    kind: 'invalid_input',
    reason: 'themes.invalid_file'
  });
  await client.themes.importTheme({
    json: JSON.stringify({ version: 1, id: 'rpc-test', name: 'RPC' })
  });
  const conflict = await client.themes
    .importTheme({
      json: JSON.stringify({
        version: 1,
        id: 'rpc-test',
        name: 'rpc-test',
        colors: { primary: ' red ' }
      })
    })
    .catch((error: unknown) => error);

  expect(conflict).toBeInstanceOf(StudyError);

  const failure = themeFailureSchema.parse(conflict);

  expect(failure.reason).toBe('themes.write_conflict');
  expect(conflict).toMatchObject({ cause: { status: 409, data: failure } });

  await client.themes.select({ id: 'rpc-test' });
  expect(await client.themes.selectedTheme({})).toBe('rpc-test');
  expect(
    (await client.themes.list({ limit: 100 })).items.find((theme) => theme.id === 'rpc-test')?.name
  ).toBe('RPC');
  await client.themes.delete({ id: 'rpc-test' });
  expect(await client.themes.selectedTheme({})).toBeNull();
});
