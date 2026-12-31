import type { SourceId } from '@study/server/api';
import {
  eq,
  short_requests,
  short_videos,
  shorts,
  source_extraction_revisions,
  stringify
} from '@study/server/testing/seed';

import { shortParts, shortVideo } from '../builders/shorts.ts';
import type { ShortPart } from '../builders/shorts.ts';
import type { ShortFixture } from '../types.ts';
import { ownedId } from './scope.ts';
import type { Created, ProjectHarness, SeedHarness } from './scope.ts';

type ShortMaterial = {
  readonly sources: readonly Created<SourceId>[];
  /** The sources of the fixture's pictures, in the same order. */
  readonly pictures?: readonly Created<SourceId>[];
};

/** Shorts of a project, made from its sources. */
export function createShorts(
  project: ProjectHarness,
  fixture: ShortFixture,
  { sources, pictures = [] }: ShortMaterial
) {
  storeShorts(project, fixture, {
    projectId: project.projectId,
    inputs: sources.map((source) => sourceInput(project, ownedId(project, source))),
    pictures: pictures.map((picture) => ownedId(project, picture))
  });
}

/** Shorts about a topic alone, outside any project. */
export function createLooseShorts(seed: SeedHarness, fixture: ShortFixture) {
  storeShorts(seed, fixture, { projectId: null, inputs: [], pictures: [] });
}

function sourceInput({ db }: SeedHarness, id: SourceId) {
  const extraction = db
    .select()
    .from(source_extraction_revisions)
    .where(eq(source_extraction_revisions.source_id, id))
    .get();

  if (!extraction) throw new RangeError('Seed shorts need a source with text');

  return {
    kind: 'source' as const,
    sourceId: id,
    revision: extraction.revision,
    snapshotId: extraction.snapshot_id
  };
}

type StoredMaterial = {
  readonly projectId: ProjectHarness['projectId'] | null;
  readonly inputs: readonly ReturnType<typeof sourceInput>[];
  readonly pictures: readonly SourceId[];
};

function storeShorts(seed: SeedHarness, fixture: ShortFixture, material: StoredMaterial) {
  const { style, language } = fixture;
  const requestId = `seed/${fixture.slug}`;
  const time = seed.now - BigInt(fixture.daysAgo) * 86400n;

  seed.db
    .insert(short_requests)
    .values({
      id: requestId,
      project_id: material.projectId,
      topic: fixture.topic,
      inputs: stringify(material.inputs),
      style,
      sequence: fixture.sequence ?? null,
      event_id: requestId,
      error_kind: fixture.failed ?? null,
      created_at: time
    })
    .run();

  // The parts of a request count down as they play, so its first one is stored last.
  for (const part of shortParts(fixture).toReversed()) {
    const { id } = seed.db
      .insert(shorts)
      .values({
        request_id: requestId,
        title: part.title,
        style,
        language,
        part: BigInt(part.part),
        parts: BigInt(part.parts),
        position: BigInt(part.position),
        pages: stringify(part.pages),
        pictures: stringify(material.pictures),
        event_id: `seed/${part.name}`,
        error_kind: part.failed ?? null,
        created_at: time,
        watched_at: part.position < (fixture.watched ?? 0) ? time : null
      })
      .returning({ id: shorts.id })
      .get();

    if (!part.failed) storeVideo(seed, id, style, part);

    seed.summary.shorts++;
  }
}

function storeVideo(
  seed: SeedHarness,
  id: typeof shorts.$inferSelect.id,
  style: ShortFixture['style'],
  part: ShortPart
) {
  const { video, poster, milliseconds, voiced } = shortVideo(part);

  seed.db
    .insert(short_videos)
    .values({
      short_id: id,
      event_id: `seed/${part.name}`,
      style,
      duration_ms: BigInt(milliseconds),
      voiced,
      poster: Buffer.from(poster),
      video: Buffer.from(video)
    })
    .run();
}
