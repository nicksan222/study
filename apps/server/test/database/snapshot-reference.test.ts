import { test } from '@study/testing';

import { Db } from '../../src/core/database/db.ts';

test.server.stable(
  'snapshot checks inspect every candidate and refuse a changed schema receipt',
  async ({ onTestFinished, createTestDatabase, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await createTestDatabase();

    onTestFinished(() => location.cleanup());
    const db = await location.open();
    const target = `${location.dir}/snapshot.sqlite`;

    await db.snapshot(target);

    assert.strictEqual(await Db.validateSnapshot(target), db.schemaIdentity());

    const candidate = await Db.openSnapshot(target);

    try {
      candidate.exec("UPDATE __drizzle_migrations SET hash='tampered'");
    } finally {
      candidate.close();
    }

    await expect(Db.validateSnapshot(target)).rejects.toThrow(/Unsupported snapshot schema/);
    assert.strictEqual(await Db.validateSnapshot(location.path), db.schemaIdentity());
  }
);
