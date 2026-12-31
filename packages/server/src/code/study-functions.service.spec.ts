import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { contract } from '#api/contract';

import { StudyFunctions } from './study-functions.service.ts';
import { isOpen } from './support/code-policy.ts';

test('code reaches every contract function the policy leaves open', async () => {
  await using app = await createTestApp();
  const functions = app.get(StudyFunctions).all();
  const open = Object.entries(contract).flatMap(([group, procedures]) =>
    Object.entries(procedures)
      .filter(([name, procedure]) => isOpen(group, name, procedure))
      .map(([name]) => `study.${group}.${name}`)
  );

  expect([...functions.keys()].toSorted()).toStrictEqual(open.toSorted());
  expect(functions.get('study.pages.list')?.changesData).toBe(false);
  expect(functions.get('study.pages.save')?.changesData).toBe(true);
});

test('code never reaches accounts, outside services, backups, files or worker controls', async () => {
  await using app = await createTestApp();
  const paths = [...app.get(StudyFunctions).all().keys()];

  expect(
    paths.filter((path) => /^study\.(auth|integrations|sync|system|voice)\./.test(path))
  ).toStrictEqual([]);

  for (const closed of [
    'study.materials.exportMaterialVersion',
    'study.notes.importNote',
    'study.settings.saveConcurrencySettings',
    'study.shorts.more',
    'study.shorts.watched',
    'study.sources.create',
    'study.sources.exportRevision',
    'study.sources.replaceSource',
    'study.sources.sourceExport',
    'study.workflows.cancelExecution'
  ])
    expect(paths).not.toContain(closed);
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
