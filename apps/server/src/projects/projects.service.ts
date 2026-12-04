import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type {
  CreateProjectInput,
  Project,
  ProjectId,
  ProjectNoteInput,
  ProjectPage,
  ProjectPageInput,
  RenameProjectInput,
  SetExamInput,
  SetProjectIconInput
} from '@study/contracts';

import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { ProjectsRepository } from './projects.repository.ts';
import { requireProject } from './projects.repository.ts';

const changes = ['projects'] as const;

function nameOf(value: string): string {
  const name = value.trim();

  if (!name || [...name].length > 100)
    throw new StudyError('invalid_input', 'invalid project name');

  return name;
}

/** Calendar dates normalize to `YYYY-MM-DD`; impossible days are rejected. */
function examOf(day: string | null): string | null {
  if (day === null) return null;

  const match = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(day);

  if (!match) throw new StudyError('invalid_input', 'invalid exam date');

  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  if (month < 1 || month > 12 || date < 1 || date > days[month - 1]!)
    throw new StudyError('invalid_input', 'invalid exam date');

  return `${match[1]!.padStart(4, '0')}-${match[2]!.padStart(2, '0')}-${match[3]!.padStart(2, '0')}`;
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
    return this.database.read((tx) => {
      const items = this.repository.list(tx, input);
      const last = items.at(-1);
      const more =
        last !== undefined &&
        items.length === input.limit &&
        this.repository.list(tx, { limit: 1, before: last.id }).length > 0;

      return { items, next: more ? last.id : null };
    });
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

  rename(input: RenameProjectInput): boolean {
    const name = nameOf(input.name);

    return this.database.transaction(changes, (tx) =>
      this.repository.rename(tx, input.id, name, this.clock.unixSeconds())
    );
  }

  setExam(input: SetExamInput): boolean {
    const examOn = examOf(input.examOn);

    return this.database.transaction(changes, (tx) =>
      this.repository.setExam(tx, input.id, examOn, this.clock.unixSeconds())
    );
  }

  setIcon(input: SetProjectIconInput): Project {
    return this.database.transaction(changes, (tx) => {
      requireProject(this.repository.find(tx, input.id));
      this.repository.setIcon(tx, input.id, input.icon, this.clock.unixSeconds());

      return requireProject(this.repository.find(tx, input.id));
    });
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
      throw new StudyError('not_found', 'Note not found');
  }
}
