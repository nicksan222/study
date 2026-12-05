import { WorkflowStorage } from '@nestjs/workflows';
import type { WorkflowScheduleSave } from '@nestjs/workflows';
import { expect, test } from 'vite-plus/test';

import { openCoreApp, removeDatabase, temporaryDatabase } from './testing/open-core-app.ts';

test('persists schedule revisions and fences writes from an expired claim', async () => {
  const path = temporaryDatabase();
  let app = await openCoreApp(path, []);
  const definition: WorkflowScheduleSave = {
    id: 'daily',
    workflow: 'review',
    declared: true,
    spec: { every: 10 },
    input: { deck: 'cells' },
    paused: false,
    wakeAt: 10,
    state: { count: 0 },
    expectRevision: null,
    releaseLease: false,
    now: 1
  };

  try {
    let store = app.get(WorkflowStorage).source;
    const saved = await store.saveSchedule(definition);

    expect(saved).toMatchObject({ revision: 1, input: definition.input, spec: definition.spec });
    expect(await store.saveSchedule(definition)).toBeNull();

    await app.close();
    app = await openCoreApp(path, []);
    store = app.get(WorkflowStorage).source;
    expect(await store.getSchedule('daily')).toEqual(saved);
    expect(await store.listSchedules({ workflow: 'other', offset: 0, limit: 1 })).toEqual([]);
    expect(await store.listSchedules({ declared: true, offset: 0, limit: 1 })).toEqual([saved]);

    const claim = {
      owner: 'first',
      token: 'first-lease',
      now: 10,
      leaseUntil: 15,
      limit: 1,
      workflows: ['review']
    };
    const next = { ...claim, owner: 'second', token: 'second-lease', now: 16, leaseUntil: 20 };

    expect(await store.claimSchedules(claim)).toMatchObject([{ id: 'daily', leaseOwner: 'first' }]);
    expect(await store.claimSchedules({ ...next, now: 15 })).toEqual([]);
    expect(await store.claimSchedules(next)).toMatchObject([{ id: 'daily', leaseOwner: 'second' }]);

    const write = { now: 17, state: { count: 1 }, wakeAt: null, release: true };

    expect(await store.writeSchedule('daily', claim.token, write)).toBe(false);
    expect(await store.writeSchedule('daily', next.token, write)).toBe(true);
    expect(await store.getSchedule('daily')).toMatchObject({
      revision: 2,
      state: write.state,
      wakeAt: null,
      leaseUntil: null
    });
    expect(await store.deleteSchedule('daily', 1)).toBe(false);
    expect(await store.deleteSchedule('daily', 2)).toBe(true);
    expect(await store.getSchedule('daily')).toBeNull();
  } finally {
    await app.close();
    await removeDatabase(path);
  }
});
