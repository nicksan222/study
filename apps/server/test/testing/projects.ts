/** @file Seeds projects and their source evidence for tests that run without the owning services. */

import { blockIdSchema } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import * as s from '@study/db';
import type { ServerContext } from '@study/server';
import { Schema } from 'effect';

import { meta } from '#testing/page-document';

type Orm = ServerContext['db']['orm'];

type SourceId = (typeof s.sources.$inferSelect)['id'];

/** Insert a project row directly, as features tested without `Projects` need. */
export function seedProject(orm: Orm, name: string) {
  return orm.insert(s.projects).values({ name, created_at: 1n, updated_at: 1n }).returning().get();
}

/** Insert a text attachment owned by `projectId`, without any stored revision; `row` overrides columns. */
export function seedSource(
  orm: Orm,
  projectId: ProjectId,
  name: string,
  row: Partial<typeof s.sources.$inferInsert> = {}
) {
  return orm
    .insert(s.sources)
    .values({
      project_id: projectId,
      origin: 'attachment',
      kind: 'text',
      mime: 'text/plain',
      name,
      size_bytes: 1n,
      sha256: Buffer.alloc(32),
      created_at: 1n,
      ...row
    })
    .returning()
    .get();
}

/** Store the raw bytes of the source's revision 1. */
export function seedRevision(orm: Orm, sourceId: SourceId) {
  orm
    .insert(s.source_snapshots)
    .values({
      source_id: sourceId,
      revision: 1n,
      bytes: Buffer.from([1]),
      kind: 'text',
      mime: 'text/plain'
    })
    .run();
}

/**
 * Commit an extracted snapshot of the source. With `text`, it holds one paragraph anchored to
 * `page` and becomes an extraction of revision 1; without it, the snapshot has no blocks.
 */
export function seedSnapshot(
  orm: Orm,
  sourceId: SourceId,
  { createdAt = 1n, text, page = 1 }: { createdAt?: bigint; text?: string; page?: number } = {}
) {
  const snapshot = orm
    .insert(s.content_snapshots)
    .values({
      source_id: sourceId,
      extractor_version: 1n,
      meta: JSON.stringify(meta),
      created_at: createdAt
    })
    .returning()
    .get();

  if (text === undefined) return snapshot;

  orm
    .insert(s.blocks)
    .values({
      document_id: snapshot.id,
      ordinal: 0n,
      kind: 'paragraph',
      editing_id: Schema.decodeUnknownSync(blockIdSchema)(crypto.randomUUID()),
      content: JSON.stringify({ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] }),
      text,
      anchor: JSON.stringify({ type: 'page', page })
    })
    .run();
  orm
    .insert(s.source_extraction_revisions)
    .values({ source_id: sourceId, revision: 1n, snapshot_id: snapshot.id })
    .run();

  return snapshot;
}

/** Record revision 1's processing request, published with `documentId` when given. */
export function seedProcessing(
  orm: Orm,
  sourceId: SourceId,
  requestId: string,
  documentId?: (typeof s.content_snapshots.$inferSelect)['id']
) {
  orm
    .insert(s.source_processing)
    .values({
      source_id: sourceId,
      revision: 1n,
      request_id: requestId,
      ...(documentId === undefined
        ? {}
        : { published_request_id: requestId, document_id: documentId })
    })
    .run();
}

/** A processed project source whose revision 1 publishes one extracted paragraph. */
export function seedSourceEvidence(
  orm: Orm,
  projectId: ProjectId,
  { name, text, page = 1 }: { name: string; text?: string; page?: number }
) {
  const source = seedSource(orm, projectId, name);

  seedRevision(orm, source.id);
  const document = seedSnapshot(orm, source.id, { text, page });

  seedProcessing(orm, source.id, 'evidence', document.id);

  return { source, document };
}
