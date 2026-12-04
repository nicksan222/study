import { plainBlock } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises source extraction integrity behavior through real persistence            │
 * │ boundaries.                                                                              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies an unpinned published source extraction is immutable until its retained       │
 * │   identity is released.                                                                  │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real service dependencies; never opens live user data. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { sql } from '@study/db';
import { transaction } from '@study/server';
import { test } from '@study/testing';

import { Sources } from '#server/features/sources/index';
import { SourcesStore } from '#server/features/sources/store/index';

test.server.stable(
  'an unpinned published source extraction is immutable until its retained identity is released',
  async ({ feature, expect }) => {
    const host = await feature(Sources.layer);
    const { orm } = host.context.db;
    const sources = await host.use(Sources);
    const source = await sources.createSource({
      name: 'immutable.txt',
      bytes: new TextEncoder().encode('Original'),
      projectId: null
    });
    const state = await sources.sourceProcessing(source.id);
    const { documentId: id } = await host.run(
      transaction((tx) =>
        tx.store(SourcesStore).publishSourceDocument({
          id: source.id,
          expectedRevision: 1,
          requestId: state.requestId!,
          document: {
            blocks: [plainBlock('paragraph', 'Original', { type: 'paragraph', index: 0 })],
            meta: {
              extractor: null,
              extractorVersion: 1,
              provider: null,
              durationMs: null,
              pageCount: null,
              refiners: [],
              waitingFor: [],
              corrected: false,
              omissions: []
            }
          }
        })
      )
    );

    for (const statement of [
      sql`UPDATE blocks SET text='Forged' WHERE document_id=${id}`,
      sql`UPDATE blocks SET editing_id='forged' WHERE document_id=${id}`,
      sql`DELETE FROM blocks WHERE document_id=${id}`,
      sql`INSERT INTO blocks(document_id,ordinal,kind,editing_id,content,text,anchor) SELECT document_id,1,kind,'extra',content,text,anchor FROM blocks WHERE document_id=${id}`,
      sql`UPDATE content_snapshots SET meta='{}' WHERE id=${id}`,
      sql`DELETE FROM content_snapshots WHERE id=${id}`,
      sql`UPDATE source_extraction_revisions SET revision=revision WHERE snapshot_id=${id}`
    ])
      expect(() => orm.run(statement)).toThrow();

    expect((await sources.currentExtraction({ id: source.id }))?.snapshotId).toBe(id);
    expect(await sources.deleteSource({ id: source.id })).toBe(true);
    expect(orm.get(sql`SELECT 1 FROM content_snapshots WHERE id=${id}`)).toBeUndefined();
    expect(orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);
