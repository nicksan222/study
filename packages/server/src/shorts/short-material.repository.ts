import { Injectable } from '@nestjs/common';
import { and, asc, eq, exists, isNull, or, sql } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

import type { PageId, PageVersionId, ProjectId } from '#api/ids';
import type { Transaction } from '#core/database';
import {
  blocks,
  page_deletions,
  page_retirements,
  page_versions,
  pages,
  project_pages,
  project_sources,
  source_processing,
  sources
} from '#schema';

import type { MaterialCandidate } from './support/least-used-material.ts';

/** What a subject's shorts can be made from; every method runs in the caller's transaction. */
@Injectable()
export class ShortMaterialRepository {
  /** The sources and pages of a subject that have text, oldest first. */
  async candidates(tx: Transaction, projectId: ProjectId): Promise<MaterialCandidate[]> {
    return [...(await this.sources(tx, projectId)), ...(await this.pages(tx, projectId))];
  }

  /** The page of every version in a subject, for the versions that earlier requests name. */
  async pageOfVersions(
    tx: Transaction,
    projectId: ProjectId
  ): Promise<ReadonlyMap<PageVersionId, PageId>> {
    const rows = await tx
      .select({ versionId: page_versions.id, pageId: page_versions.page_id })
      .from(page_versions)
      .innerJoin(project_pages, eq(project_pages.page_id, page_versions.page_id))
      .where(eq(project_pages.project_id, projectId))
      .all();

    return new Map(rows.map(({ versionId, pageId }) => [versionId, pageId]));
  }

  /** Sources added to the subject or linked to it, once the text of their latest file is known. */
  private async sources(tx: Transaction, projectId: ProjectId): Promise<MaterialCandidate[]> {
    const linked = tx
      .select({ id: project_sources.source_id })
      .from(project_sources)
      .where(
        and(eq(project_sources.source_id, sources.id), eq(project_sources.project_id, projectId))
      );
    const rows = await tx
      .select({
        sourceId: sources.id,
        revision: source_processing.revision,
        snapshotId: source_processing.document_id
      })
      .from(sources)
      .innerJoin(source_processing, eq(source_processing.source_id, sources.id))
      .where(
        and(
          or(eq(sources.project_id, projectId), exists(linked)),
          eq(source_processing.request_id, source_processing.published_request_id),
          this.hasText(tx, source_processing.document_id)
        )
      )
      .orderBy(asc(sources.id))
      .all();

    return rows.flatMap(({ sourceId, revision, snapshotId }) =>
      snapshotId === null ? [] : [{ kind: 'source' as const, sourceId, revision, snapshotId }]
    );
  }

  /** The pages of a subject as they read now, without archived and deleted ones. */
  private async pages(tx: Transaction, projectId: ProjectId): Promise<MaterialCandidate[]> {
    const versions = await tx
      .select({
        pageId: page_versions.page_id,
        versionId: page_versions.id,
        readable: sql<number>`${this.hasText(tx, page_versions.content_snapshot_id)}`.mapWith(
          Boolean
        )
      })
      .from(page_versions)
      .innerJoin(project_pages, eq(project_pages.page_id, page_versions.page_id))
      .innerJoin(pages, eq(pages.id, page_versions.page_id))
      .leftJoin(page_deletions, eq(page_deletions.page_id, page_versions.page_id))
      .leftJoin(page_retirements, eq(page_retirements.version_id, page_versions.id))
      .where(
        and(
          eq(project_pages.project_id, projectId),
          eq(page_versions.status, 'published'),
          isNull(pages.archived_at),
          isNull(page_deletions.page_id),
          isNull(page_retirements.version_id)
        )
      )
      .orderBy(asc(page_versions.page_id), asc(page_versions.number))
      .all();
    // The last version of each page is the one the student reads.
    const latest = new Map(versions.map((version) => [version.pageId, version]));

    return [...latest.values()].flatMap(({ pageId, versionId, readable }) =>
      readable ? [{ kind: 'page' as const, pageId, versionId }] : []
    );
  }

  private hasText(tx: Transaction, snapshot: AnySQLiteColumn) {
    return exists(
      tx
        .select({ id: blocks.id })
        .from(blocks)
        .where(and(eq(blocks.document_id, snapshot), sql`trim(${blocks.text}) <> ''`))
    );
  }
}
