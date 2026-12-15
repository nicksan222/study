import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from './files.ts';
import { preferences, projects } from './schema.ts';
import { tursoSyncServer } from './turso-sync-server.stub.ts';
import { Turso } from './turso.ts';

const turso = new Turso();

test('an ambiguous push pauses retries across restarts without blocking offline edits', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/paused.db';
  await using site = tursoSyncServer.start().always('batch', { body: 'incomplete batch response' });
  const remote = { url: site.url.origin, authToken: 'test' };
  const first = await turso.open(path);

  try {
    await first.orm.insert(projects).values({ name: 'Before', created_at: 1n, updated_at: 1n });
    await expect(first.sync!(remote)).rejects.toThrow('Synchronization paused');
    await first.orm.insert(projects).values({ name: 'After', created_at: 2n, updated_at: 2n });
  } finally {
    await first.close();
  }

  const next = await turso.open(path);

  try {
    await expect(next.sync!(remote)).rejects.toThrow('paused after a rejected batch');
    expect(
      await next.orm.select({ name: projects.name }).from(projects).orderBy(projects.id)
    ).toEqual([{ name: 'Before' }, { name: 'After' }]);
    expect(site.unexpected).toHaveLength(0);
  } finally {
    await next.close();
  }
});

test('sync refuses to replay over local device preferences', async () => {
  const replica = await turso.open(':memory:');

  try {
    const row = { scope: 'private.test', key: 'test', value: '{}' };

    await replica.orm.insert(preferences).values(row);
    await expect(
      replica.sync!({ url: 'https://invalid.invalid', authToken: 'unused' })
    ).rejects.toThrow('Device preferences');
    expect(await replica.orm.select().from(preferences).get()).toMatchObject(row);
  } finally {
    await replica.close();
  }
});
