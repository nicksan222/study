import { projectIdSchema } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';

test('an unreadable row fails its reads until the fault is lifted', async () => {
  await using app = await createTestApp();
  const project = await app.client.projects.create({ name: 'Biology' });

  {
    using _fault = app.failRowReads('projects', project.id);

    await expect(app.client.projects.list({ limit: 10 })).rejects.toBeDefined();
  }

  await expect(app.client.projects.list({ limit: 10 })).resolves.toBeDefined();
});

test('procedures return projects and typed failures', async () => {
  await using app = await createTestApp();
  const projects = app.client.projects;
  const id = projectIdSchema.parse(999n);

  await expect(projects.get({ id })).rejects.toMatchObject({ kind: 'not_found' });
  expect(await projects.find({ id })).toBeNull();
  const invalidName = { kind: 'invalid_input', message: 'invalid project name' };

  await expect(projects.create({ name: ' ' })).rejects.toMatchObject(invalidName);
  const created = await projects.create({ name: ' Test ' });

  expect(created.name).toBe('Test');
  await expect(projects.rename({ id: created.id, name: '😀'.repeat(101) })).rejects.toMatchObject(
    invalidName
  );

  expect(created.icon).toStrictEqual({ kind: 'automatic', color: 'neutral' });
  const monogram = { kind: 'monogram', value: 'BIO', color: 'neutral' } as const;

  expect((await projects.setIcon({ id: created.id, icon: monogram })).icon).toStrictEqual(monogram);
  expect((await projects.get({ id: created.id })).icon).toStrictEqual(monogram);
  await expect(projects.rename({ id: created.id, name: ' Cell Biology ' })).resolves.toMatchObject({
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
