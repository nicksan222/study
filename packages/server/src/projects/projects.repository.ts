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
  async find(tx: Transaction, id: ProjectId): Promise<Project | null> {
    const row = await tx.orm.select().from(projects).where(eq(projects.id, id)).get();

    return row ? project(row) : null;
  }

  async require(tx: Transaction, id: ProjectId): Promise<Project> {
    return this.requireProject(await this.find(tx, id));
  }

  async findByName(tx: Transaction, name: string): Promise<Project | null> {
    const row = await tx.orm
      .select()
      .from(projects)
      .where(eq(projects.name, name))
      .orderBy(projects.id)
      .get();

    return row ? project(row) : null;
  }

  /** Newest first, strictly before `before` when given. */
  async list(tx: Transaction, input: { readonly limit: number; readonly before?: ProjectId }) {
    const rows = (
      await tx.orm
        .select()
        .from(projects)
        .where(input.before === undefined ? undefined : lt(projects.id, input.before))
        .orderBy(desc(projects.id))
        .limit(input.limit + 1)
        .all()
    ).map(project);

    return pageById(rows, input.limit);
  }

  async create(tx: Transaction, name: string, timestamp: bigint): Promise<Project> {
    return project(
      await tx.orm
        .insert(projects)
        .values({ name, created_at: timestamp, updated_at: timestamp })
        .returning()
        .get()
    );
  }

  async update(
    tx: Transaction,
    id: ProjectId,
    changes: Partial<Pick<typeof projects.$inferInsert, 'name' | 'icon' | 'exam_on'>>,
    timestamp: bigint
  ): Promise<Project> {
    const row = await tx.orm
      .update(projects)
      .set({ ...changes, updated_at: timestamp })
      .where(eq(projects.id, id))
      .returning()
      .get();

    return this.requireProject(row ? project(row) : null);
  }

  async delete(tx: Transaction, id: ProjectId): Promise<boolean> {
    return (await tx.orm.delete(projects).where(eq(projects.id, id)).run()).changes !== 0;
  }

  async noteExists(tx: Transaction, id: ProjectNoteInput['noteId']): Promise<boolean> {
    return (
      (await tx.orm.select({ id: notes.id }).from(notes).where(eq(notes.id, id)).get()) !==
      undefined
    );
  }

  async addNote(tx: Transaction, { projectId, noteId }: ProjectNoteInput): Promise<void> {
    await tx.orm
      .insert(project_notes)
      .values({ project_id: projectId, note_id: noteId })
      .onConflictDoNothing()
      .run();
  }

  async removeNote(tx: Transaction, { projectId, noteId }: ProjectNoteInput): Promise<void> {
    await tx.orm
      .delete(project_notes)
      .where(and(eq(project_notes.project_id, projectId), eq(project_notes.note_id, noteId)))
      .run();
  }

  private requireProject(value: Project | null): Project {
    if (!value) throw featureErrors.notFound('Project not found');

    return value;
  }
}
