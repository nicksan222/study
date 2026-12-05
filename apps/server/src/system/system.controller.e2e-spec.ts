import { createStudyClient } from '@study/contracts';
import type { Change } from '@study/contracts';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { awaitChange } from '../../test/testing/live-queries.ts';
import { ChangeFeedService } from '../core/database/change-feed.service.ts';

let app: TestApp;

beforeEach(async () => {
  app = await createTestApp({ reconciliationMs: 60_000 });
});

afterEach(() => app.close());

async function next(changes: AsyncIterator<Change>): Promise<Change> {
  const result = await changes.next();

  if (result.done) throw new Error('change stream ended');

  return result.value;
}

test('streams the scopes of a commit made by another client', async () => {
  const writer = createStudyClient({ url: app.url });

  expect(
    await awaitChange(app, 'projects', () => writer.projects.create({ name: 'Biology' }))
  ).toContain('projects');
});

test('shuts down with an observed change stream still open', async () => {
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
  await app.close();
  app = await createTestApp({ reconciliationMs: 20 });

  const controller = new AbortController();
  const changes = await app.client.system.changes({}, { signal: controller.signal });

  // Dropping every listener loses the hint; committed revisions still report the write.
  app.get(ChangeFeedService).clear();
  await app.client.projects.create({ name: 'Chemistry' });

  expect(await next(changes)).toContain('projects');

  controller.abort();
});
