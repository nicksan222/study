import { expect } from 'vite-plus/test';

import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';

import type { TestApp } from './create-test-app.ts';

/** Rejected data cannot replace a backup that was saved before the damage. */
export async function expectRejectedBackup(app: TestApp, corrupt: (tx: Transaction) => void) {
  const intact = await app.client.system.createBackup({});

  await app.get(DatabaseService).transaction([], corrupt);

  await expect(app.client.system.createBackup({})).rejects.toMatchObject({ kind: 'invalid_input' });

  return { intact, backups: await app.client.system.listBackups({}) };
}
