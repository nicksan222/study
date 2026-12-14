import { Test } from '@nestjs/testing';
import { describe, expect, onTestFinished, test } from 'vite-plus/test';

import { BackupsService } from '#core/backups/backups.service';
import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import type { SQL } from '#core/database/index';
import { ChangeStreamService } from '#core/live/change-stream.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { SystemRepository } from './system.repository.ts';
import { SystemService } from './system.service.ts';

async function open() {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [
      SystemService,
      SystemRepository,
      ChangeStreamService,
      { provide: BackupsService, useValue: {} },
      { provide: WorkflowControlService, useValue: { workersRunning: () => false } }
    ]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const database = module.get(DatabaseService);
  const system = module.get(SystemService);

  return {
    system,
    run: (...queries: SQL[]) =>
      database.transaction([], (tx) => {
        for (const query of queries) tx.orm.run(query);
      }),
    scope: () => database.read((tx) => system.backupScope(tx))
  };
}

describe('SystemService', () => {
  test('owns the backup scope and blocks a restore while deletions are pending', async () => {
    const { system, run, scope } = await open();

    run(sql`INSERT INTO projects (id,name,created_at,updated_at) VALUES (1,'Physics',1,2)`);
    expect(scope()).toMatchObject({ collections: 1, sources: 0, tombstones: 0 });
    expect(system.backupRestoreBlocked(scope())).toBe(false);
    expect(system.backupRestoreBlocked({ ...scope(), tombstones: 1 })).toBe(true);
    expect(system.backupRestoreBlocked({ ...scope(), historyPrunes: 1 })).toBe(true);
  });

  test('reports disabled workers and rejects requests to start them', async () => {
    const { system } = await open();

    expect(system.health()).toStrictEqual({
      protocolVersion: 1,
      workersRunning: false,
      testMode: false
    });
    expect(() => system.startWorkers()).toThrow(
      expect.objectContaining({
        kind: 'unsupported',
        message: 'Workers are disabled for this process'
      })
    );
  });
});
