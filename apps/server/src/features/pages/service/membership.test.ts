/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Project and note memberships never own an authored document's lifetime.            │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies native authored project links are idempotent and project/note deletion        │
 * │   preserves independent versions.                                                        │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real service dependencies; never opens live user data. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { projectIdSchema } from '@study/contracts';
import { sql } from '@study/db';
import { test } from '@study/testing';

import { deletionDocument } from '#testing/material-deletion';

test.server.stable(
  'native authored project links are idempotent and project/note deletion preserves independent versions',
  async ({ rpc, server, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const a = await rpc.call('projects.createProject', { name: 'A' });
    const b = await rpc.call('projects.createProject', { name: 'B' });
    const note = await rpc.call('notes.createUntitledNote', {});
    const document = await rpc.call('pages.create', {
      createKey: crypto.randomUUID(),
      title: 'Independent',
      document: deletionDocument('Retained body'),
      inputs: [],
      citations: [],
      projectId: a.id,
      noteId: note.id
    });

    assert.ok(document.version);

    const link = { pageId: document.id, projectId: b.id };

    await rpc.call('pages.attachProject', link);
    await rpc.call('pages.attachProject', link);
    expect((await rpc.call('pages.page', { id: document.id })).projectIds).toStrictEqual([
      a.id,
      b.id
    ]);

    const missing = { ...link, projectId: projectIdSchema.make(b.id + 999n) };

    await expect(rpc.call('pages.attachProject', missing)).rejects.toMatchObject({
      kind: 'not_found'
    });
    await expect(rpc.call('pages.detachProject', missing)).rejects.toMatchObject({
      kind: 'not_found'
    });
    await rpc.call('pages.detachProject', { pageId: document.id, projectId: a.id });
    await rpc.call('pages.detachProject', { pageId: document.id, projectId: a.id });
    await rpc.call('projects.deleteProject', { id: a.id });
    await rpc.call('projects.deleteProject', { id: b.id });
    expect((await rpc.call('pages.page', { id: document.id })).projectIds).toStrictEqual([]);
    expect(await rpc.call('pages.version', { id: document.version.id })).toStrictEqual(
      document.version
    );
    await rpc.call('notes.deleteNote', { id: note.id });

    const cleanup = Promise.withResolvers<'completed' | 'failed'>();
    const observeCleanup = () => {
      const deletion = server.store.db.orm.get<{ status: 'pending' | 'completed' | 'failed' }>(
        sql`SELECT status FROM note_deletions WHERE note_id=${note.id}`
      );

      if (deletion?.status === 'completed' || deletion?.status === 'failed')
        cleanup.resolve(deletion.status);
    };
    const unsubscribe = server.store.subscribe(observeCleanup);

    try {
      observeCleanup();
      await rpc.call('system.startWorkers', {});
      expect(await cleanup.promise).toBe('completed');
    } finally {
      unsubscribe();
    }

    await rpc.reopen();

    expect(await rpc.call('pages.version', { id: document.version.id })).toStrictEqual(
      document.version
    );

    const all = await rpc.call('pages.pages', { limit: 10, archived: false });
    const { db } = server.store;

    assert.strictEqual(all.items[0]?.id, document.id);
    assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM note_pages`)?.n, 0n);
    assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM project_pages`)?.n, 0n);
    assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM materials`)?.n, 0n);
    expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);
