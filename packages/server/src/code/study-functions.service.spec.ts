import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { StudyFunctions } from './study-functions.service.ts';

test('code reaches the open groups and no others', async () => {
  await using app = await createTestApp();
  const functions = app.get(StudyFunctions).all();
  const groups = new Set([...functions.keys()].map((path) => path.split('.')[1]));

  expect([...groups].toSorted()).toStrictEqual([
    'learning',
    'materials',
    'notes',
    'pages',
    'projects',
    'recordings',
    'settings',
    'sources',
    'themes',
    'workflows'
  ]);

  for (const off of [
    'study.sources.exportRevision',
    'study.workflows.cancelExecution',
    'study.settings.saveConcurrencySettings'
  ])
    expect(functions.has(off)).toBe(false);

  expect(functions.get('study.pages.list')?.changesData).toBe(false);
  expect(functions.get('study.pages.save')?.changesData).toBe(true);
});

test('search describes the best matches and names the rest', async () => {
  await using app = await createTestApp();
  const functions = app.get(StudyFunctions);
  const { functions: found } = functions.search('rename a project');

  expect(found[0]).toMatchObject({
    name: 'study.projects.rename',
    changesData: true,
    input: { type: 'object', properties: { name: { type: 'string' } } }
  });
  expect(functions.search('zzz')).toStrictEqual({ functions: [], more: [] });
  expect(functions.search('').more).toContain('study.pages.get');

  for (const query of ['pages', 'materials', 'notes', 'sources create save'])
    expect(JSON.stringify(functions.search(query)).length).toBeLessThan(40_000);
});
