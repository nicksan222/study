import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';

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
import { requireProject } from './projects.repository.ts';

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

  get(id: ProjectId): Project {
    return requireProject(this.find(id));
  }

  find(id: ProjectId): Project | null {
    return this.database.read((tx) => this.repository.find(tx, id));
  }

  /** `next` is the cursor for the following page, or null on the last page. */
  list(input: ProjectPageInput): ProjectPage {
    return this.database.read((tx) => this.repository.list(tx, input));
  }

  create(input: CreateProjectInput): Project {
    const name = nameOf(input.name);

    return this.database.transaction(changes, (tx) =>
      this.repository.create(tx, name, this.clock.unixSeconds())
    );
  }

  /** The oldest project with this name, created when there is none. */
  ensure(input: CreateProjectInput): Project {
    const name = nameOf(input.name);

    return this.database.transaction(
      changes,
      (tx) =>
        this.repository.findByName(tx, name) ??
        this.repository.create(tx, name, this.clock.unixSeconds())
    );
  }

  rename(input: RenameProjectInput): Project {
    const name = nameOf(input.name);

    return this.database.transaction(changes, (tx) =>
      this.repository.update(tx, input.id, { name }, this.clock.unixSeconds())
    );
  }

  setExam(input: SetExamInput): Project {
    const day = setExamInputSchema.shape.examOn.safeParse(input.examOn);

    if (!day.success) throw featureErrors.invalidInput('invalid exam date');

    return this.database.transaction(changes, (tx) =>
      this.repository.update(tx, input.id, { exam_on: day.data }, this.clock.unixSeconds())
    );
  }

  setIcon(input: SetProjectIconInput): Project {
    return this.database.transaction(changes, (tx) =>
      this.repository.update(tx, input.id, { icon: input.icon }, this.clock.unixSeconds())
    );
  }

  delete(id: ProjectId): boolean {
    return this.database.transaction(changes, (tx) => this.repository.delete(tx, id));
  }

  addNote(input: ProjectNoteInput): void {
    this.database.transaction(changes, (tx) => {
      this.assertMembership(tx, input);
      this.repository.addNote(tx, input);
    });
  }

  removeNote(input: ProjectNoteInput): void {
    this.database.transaction(changes, (tx) => {
      this.assertMembership(tx, input);
      this.repository.removeNote(tx, input);
    });
  }

  private assertMembership(
    tx: Parameters<ProjectsRepository['find']>[0],
    input: ProjectNoteInput
  ): void {
    requireProject(this.repository.find(tx, input.projectId));

    if (!this.repository.noteExists(tx, input.noteId))
      throw featureErrors.notFound('Note not found');
  }
}
