import { createStudyClient } from '@study/contracts';
import type { Change } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import { awaitChange } from '../../test/testing/live-queries.ts';
import { ChangeFeedService } from '../core/database/change-feed.service.ts';

async function next(changes: AsyncIterator<Change>): Promise<Change> {
  const result = await changes.next();

  if (result.done) throw new Error('change stream ended');

  return result.value;
}

test('procedures are served over RPC', async () => {
  await using app = await createTestApp();
  const { client } = app;

  expect(await client.system.health({})).toStrictEqual({
    protocolVersion: 1,
    workersRunning: true,
    testMode: false
  });
  await client.system.startWorkers({});
  await expect(client.system.stopWorkers({})).rejects.toMatchObject({ kind: 'unsupported' });
  await expect(client.system.search({ query: 'a', limit: 101 })).rejects.toBeDefined();

  const created = await client.projects.create({ name: 'Biology' });

  expect((await client.system.search({ query: 'biology', kinds: ['project'] })).hits).toMatchObject(
    [{ kind: 'project', title: 'Biology', target: { id: created.id } }]
  );
  expect(await client.system.listBackups({})).toStrictEqual([]);

  const backup = await client.system.createBackup({});

  expect((await client.system.listBackups({})).map(({ id }) => id)).toStrictEqual([backup.id]);
  expect((await client.system.restoreStatus({})).state).toBeDefined();
  await client.system.deleteBackup({ id: backup.id });
  expect(await client.system.listBackups({})).toStrictEqual([]);
});

test('streams the scopes of a commit made by another client', async () => {
  await using app = await createTestApp({ reconciliationMs: 60_000 });
  const writer = createStudyClient({ url: app.url });

  expect(
    await awaitChange(app, 'projects', () => writer.projects.create({ name: 'Biology' }))
  ).toContain('projects');
});

test('shuts down with an observed change stream still open', async () => {
  await using app = await createTestApp({ reconciliationMs: 60_000 });
  const controller = new AbortController();

  try {
    const changes = await app.client.system.changes({}, { signal: controller.signal });

    await app.client.projects.create({ name: 'Visible before shutdown' });
    expect(await next(changes)).toContain('projects');
    const cleanup = setTimeout(() => controller.abort(), 5_000);

    try {
      await app.close();
      expect(controller.signal.aborted).toBe(false);
    } finally {
      clearTimeout(cleanup);
    }
  } finally {
    controller.abort();
  }
});

test('reports commits a hint did not announce from committed revisions', async () => {
  await using app = await createTestApp({ reconciliationMs: 20 });
  const controller = new AbortController();
  const changes = await app.client.system.changes({}, { signal: controller.signal });

  // Dropping every listener loses the hint; committed revisions still report the write.
  app.get(ChangeFeedService).clear();
  await app.client.projects.create({ name: 'Chemistry' });

  expect(await next(changes)).toContain('projects');

  controller.abort();
});
