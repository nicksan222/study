/** @file Reads and writes project rows, translating them to and from the canonical project. */

import type { Project, ProjectId, ProjectPageInput } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { eq, projects as table } from '@study/db';
import { unixSeconds } from '@study/server';
import type { StoreResources } from '@study/server';

type Row = typeof table.$inferSelect;

/** The fields of a project its owner can change. */
export type ProjectChanges = Partial<Pick<Project, 'name' | 'examOn' | 'icon'>>;

function toProject({ exam_on, created_at, updated_at, ...row }: Row) {
  return {
    ...row,
    examOn: exam_on,
    createdAt: created_at,
    updatedAt: updated_at
  } satisfies Project;
}

function notFound(): never {
  throw new StudyError('not_found', 'Project not found');
}

/** Project row access over one transaction. */
export function makeProjectRows({ db, timestampClock }: StoreResources) {
  return {
    /** The project, if it exists. */
    find(id: ProjectId) {
      const row = db.orm.query.projects.findFirst({ where: { id } }).sync();

      return row && toProject(row);
    },

    /** The project, or `not_found`. */
    get(id: ProjectId) {
      const row = db.orm.query.projects.findFirst({ where: { id } }).sync();

      return row ? toProject(row) : notFound();
    },

    /** The earliest project with exactly this name. */
    findByName(name: string) {
      const row = db.orm.query.projects
        .findFirst({ where: { name }, orderBy: { id: 'asc' } })
        .sync();

      return row && toProject(row);
    },

    /** One page, newest first; `next` is set only when older projects remain. */
    page({ before, limit }: ProjectPageInput) {
      const rows = db.orm.query.projects
        .findMany({
          where: before === undefined ? {} : { id: { lt: before } },
          orderBy: { id: 'desc' },
          limit: limit + 1
        })
        .sync();
      const items = rows.slice(0, limit).map(toProject);

      return { items, next: rows.length > limit ? items.at(-1)!.id : null };
    },

    insert(name: string) {
      const timestamp = unixSeconds(timestampClock);

      return toProject(
        db.orm
          .insert(table)
          .values({ name, created_at: timestamp, updated_at: timestamp })
          .returning()
          .get()
      );
    },

    /** The updated project, or `not_found`. */
    update(id: ProjectId, { name, examOn, icon }: ProjectChanges) {
      const row = db.orm
        .update(table)
        .set({ name, exam_on: examOn, icon, updated_at: unixSeconds(timestampClock) })
        .where(eq(table.id, id))
        .returning()
        .get();

      return row ? toProject(row) : notFound();
    },

    /** Whether a project was removed. */
    remove(id: ProjectId) {
      return db.orm.delete(table).where(eq(table.id, id)).run().changes !== 0;
    }
  };
}
