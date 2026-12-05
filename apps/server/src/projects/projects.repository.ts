import { Injectable } from '@nestjs/common';
import { projectIconSchema, projectIdSchema, StudyError } from '@study/contracts';
import type { Project, ProjectIcon, ProjectId, ProjectNoteInput } from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';
import {
  and,
  desc,
  eq,
  lt,
  notes,
  pageById,
  project_notes,
  projects
} from '../core/database/index.ts';

function project(value: typeof projects.$inferSelect): Project {
  return {
    id: value.id,
    name: value.name,
    icon: projectIconSchema.parse(
      value.icon === null
        ? { kind: 'automatic', color: value.icon_color }
        : { kind: value.icon_kind, value: value.icon, color: value.icon_color }
    ),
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
    const result = tx.orm
      .insert(projects)
      .values({ name, created_at: timestamp, updated_at: timestamp })
      .run();

    return {
      id: projectIdSchema.parse(BigInt(result.lastInsertRowid)),
      name,
      icon: { kind: 'automatic', color: 'neutral' },
      examOn: null,
      createdAt: timestamp,
      updatedAt: timestamp
    };
  }

  rename(tx: Transaction, id: ProjectId, name: string, timestamp: bigint): boolean {
    return (
      tx.orm.update(projects).set({ name, updated_at: timestamp }).where(eq(projects.id, id)).run()
        .changes !== 0
    );
  }

  setExam(tx: Transaction, id: ProjectId, examOn: string | null, timestamp: bigint): boolean {
    return (
      tx.orm
        .update(projects)
        .set({ exam_on: examOn, updated_at: timestamp })
        .where(eq(projects.id, id))
        .run().changes !== 0
    );
  }

  setIcon(tx: Transaction, id: ProjectId, icon: ProjectIcon, timestamp: bigint): boolean {
    return (
      tx.orm
        .update(projects)
        .set({
          icon: icon.kind === 'automatic' ? null : icon.value,
          icon_kind: icon.kind === 'automatic' ? 'monogram' : icon.kind,
          icon_color: icon.color,
          updated_at: timestamp
        })
        .where(eq(projects.id, id))
        .run().changes !== 0
    );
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
}

export function requireProject(project: Project | null): Project {
  if (!project) throw new StudyError('not_found', 'Project not found');

  return project;
}
