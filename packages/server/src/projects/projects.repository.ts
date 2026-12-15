import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import { and, desc, eq, lt, notes, pageById, project_notes, projects } from '#core/database/index';

import type { ProjectId } from '../api/ids.ts';
import type { ProjectNoteInput } from './dto/project-inputs.dto.ts';
import type { Project } from './entities/project.entity.ts';
import * as featureErrors from './errors.ts';

function project(value: typeof projects.$inferSelect): Project {
  return {
    id: value.id,
    name: value.name,
    icon: value.icon,
    examOn: value.exam_on,
    createdAt: value.created_at,
    updatedAt: value.updated_at
  };
}

/** Project rows; every method runs inside the caller's transaction. */
@Injectable()
export class ProjectsRepository {
  find(tx: Transaction, id: ProjectId): Project | null {
    const row = tx.orm.select().from(projects).where(eq(projects.id, id)).get();

    return row ? project(row) : null;
  }

  require(tx: Transaction, id: ProjectId): Project {
    return this.requireProject(this.find(tx, id));
  }

  findByName(tx: Transaction, name: string): Project | null {
    const row = tx.orm
      .select()
      .from(projects)
      .where(eq(projects.name, name))
      .orderBy(projects.id)
      .get();

    return row ? project(row) : null;
  }

  /** Newest first, strictly before `before` when given. */
  list(tx: Transaction, input: { readonly limit: number; readonly before?: ProjectId }) {
    const rows = tx.orm
      .select()
      .from(projects)
      .where(input.before === undefined ? undefined : lt(projects.id, input.before))
      .orderBy(desc(projects.id))
      .limit(input.limit + 1)
      .all()
      .map(project);

    return pageById(rows, input.limit);
  }

  create(tx: Transaction, name: string, timestamp: bigint): Project {
    return project(
      tx.orm
        .insert(projects)
        .values({ name, created_at: timestamp, updated_at: timestamp })
        .returning()
        .get()
    );
  }

  update(
    tx: Transaction,
    id: ProjectId,
    changes: Partial<Pick<typeof projects.$inferInsert, 'name' | 'icon' | 'exam_on'>>,
    timestamp: bigint
  ): Project {
    const row = tx.orm
      .update(projects)
      .set({ ...changes, updated_at: timestamp })
      .where(eq(projects.id, id))
      .returning()
      .get();

    return this.requireProject(row ? project(row) : null);
  }

  delete(tx: Transaction, id: ProjectId): boolean {
    return tx.orm.delete(projects).where(eq(projects.id, id)).run().changes !== 0;
  }

  noteExists(tx: Transaction, id: ProjectNoteInput['noteId']): boolean {
    return tx.orm.select({ id: notes.id }).from(notes).where(eq(notes.id, id)).get() !== undefined;
  }

  addNote(tx: Transaction, { projectId, noteId }: ProjectNoteInput): void {
    tx.orm
      .insert(project_notes)
      .values({ project_id: projectId, note_id: noteId })
      .onConflictDoNothing()
      .run();
  }

  removeNote(tx: Transaction, { projectId, noteId }: ProjectNoteInput): void {
    tx.orm
      .delete(project_notes)
      .where(and(eq(project_notes.project_id, projectId), eq(project_notes.note_id, noteId)))
      .run();
  }

  private requireProject(value: Project | null): Project {
    if (!value) throw featureErrors.notFound('Project not found');

    return value;
  }
}
