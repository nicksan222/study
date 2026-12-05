import { StudyError, themeFailureSchema } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';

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
