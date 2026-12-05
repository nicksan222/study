import { projectIdSchema } from '@study/contracts';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';

let app: TestApp;

beforeEach(async () => {
  app = await createTestApp();
});

afterEach(() => app.close());

test('procedures return projects and typed failures', async () => {
  const projects = app.client.projects;
  const id = projectIdSchema.parse(999n);

  await expect(projects.get({ id })).rejects.toMatchObject({ kind: 'not_found' });
  expect(await projects.find({ id })).toBeNull();
  await expect(projects.create({ name: ' ' })).rejects.toMatchObject({ kind: 'invalid_input' });
  const created = await projects.create({ name: 'Test' });

  expect(created.icon).toStrictEqual({ kind: 'automatic', color: 'neutral' });
  const monogram = { kind: 'monogram', value: 'BIO', color: 'neutral' } as const;

  expect((await projects.setIcon({ id: created.id, icon: monogram })).icon).toStrictEqual(monogram);
  expect((await projects.get({ id: created.id })).icon).toStrictEqual(monogram);
  await expect(projects.rename({ id: created.id, name: 'Cell Biology' })).resolves.toMatchObject({
    id: created.id,
    name: 'Cell Biology',
    icon: monogram
  });
  await expect(projects.rename({ id, name: 'Unknown' })).rejects.toMatchObject({
    kind: 'not_found'
  });
  await expect(projects.setExam({ id: created.id, examOn: '2024-2-29' })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
  await expect(projects.setExam({ id: created.id, examOn: '2024-02-29' })).resolves.toMatchObject({
    id: created.id,
    examOn: '2024-02-29'
  });
  expect((await projects.get({ id: created.id })).icon).toStrictEqual(monogram);
  const automatic = await projects.setIcon({
    id: created.id,
    icon: { kind: 'automatic', color: 'neutral' }
  });

  expect(automatic.icon).toStrictEqual({ kind: 'automatic', color: 'neutral' });
  expect(automatic.name).toBe('Cell Biology');
  await expect(
    projects.setIcon({ id, icon: { kind: 'monogram', value: 'A', color: 'neutral' } })
  ).rejects.toMatchObject({ kind: 'not_found' });
});
