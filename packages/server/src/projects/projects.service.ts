import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import type { ProjectId } from '../api/ids.ts';
import { createProjectInputSchema, setExamInputSchema } from './dto/project-inputs.dto.ts';
import type {
  CreateProjectInput,
  ProjectNoteInput,
  RenameProjectInput,
  SetExamInput,
  SetProjectIconInput
} from './dto/project-inputs.dto.ts';
import type { ProjectPage, ProjectPageInput } from './dto/project-page.dto.ts';
import type { Project } from './entities/project.entity.ts';
import * as featureErrors from './errors.ts';
import { ProjectsRepository } from './projects.repository.ts';

const changes = ['projects'] as const;

function nameOf(value: string): string {
  const parsed = createProjectInputSchema.shape.name.safeParse(value);

  if (!parsed.success || !parsed.data || [...parsed.data].length > 100)
    throw featureErrors.invalidInput('invalid project name');

  return parsed.data;
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: ProjectsRepository,
    private readonly clock: Clock
  ) {}

  get(id: ProjectId): Promise<Project> {
    return this.database.read((tx) => this.repository.require(tx, id));
  }

  find(id: ProjectId): Promise<Project | null> {
    return this.database.read((tx) => this.repository.find(tx, id));
  }

  /** `next` is the cursor for the following page, or null on the last page. */
  list(input: ProjectPageInput): Promise<ProjectPage> {
    return this.database.read((tx) => this.repository.list(tx, input));
  }

  async create(input: CreateProjectInput): Promise<Project> {
    const name = nameOf(input.name);

    return this.database.transaction(changes, (tx) =>
      this.repository.create(tx, name, this.clock.unixSeconds())
    );
  }

  /** The oldest project with this name, created when there is none. */
  async ensure(input: CreateProjectInput): Promise<Project> {
    const name = nameOf(input.name);

    return this.database.transaction(
      changes,
      async (tx) =>
        (await this.repository.findByName(tx, name)) ??
        (await this.repository.create(tx, name, this.clock.unixSeconds()))
    );
  }

  async rename(input: RenameProjectInput): Promise<Project> {
    const name = nameOf(input.name);

    return this.database.transaction(changes, (tx) =>
      this.repository.update(tx, input.id, { name }, this.clock.unixSeconds())
    );
  }

  async setExam(input: SetExamInput): Promise<Project> {
    const day = setExamInputSchema.shape.examOn.safeParse(input.examOn);

    if (!day.success) throw featureErrors.invalidInput('invalid exam date');

    return this.database.transaction(changes, (tx) =>
      this.repository.update(tx, input.id, { exam_on: day.data }, this.clock.unixSeconds())
    );
  }

  setIcon(input: SetProjectIconInput): Promise<Project> {
    return this.database.transaction(changes, (tx) =>
      this.repository.update(tx, input.id, { icon: input.icon }, this.clock.unixSeconds())
    );
  }

  delete(id: ProjectId): Promise<boolean> {
    return this.database.transaction(changes, (tx) => this.repository.delete(tx, id));
  }

  async addNote(input: ProjectNoteInput): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.assertMembership(tx, input);
      await this.repository.addNote(tx, input);
    });
  }

  async removeNote(input: ProjectNoteInput): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.assertMembership(tx, input);
      await this.repository.removeNote(tx, input);
    });
  }

  private async assertMembership(tx: Transaction, input: ProjectNoteInput): Promise<void> {
    await this.repository.require(tx, input.projectId);

    if (!(await this.repository.noteExists(tx, input.noteId)))
      throw featureErrors.notFound('Note not found');
  }
}
