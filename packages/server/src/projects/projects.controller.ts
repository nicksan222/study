import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';

import type {
  CreateProjectInput,
  ProjectIdInput,
  ProjectNoteInput,
  RenameProjectInput,
  SetExamInput,
  SetProjectIconInput
} from './dto/project-inputs.dto.ts';
import type { ProjectPageInput } from './dto/project-page.dto.ts';
import { ProjectsService } from './projects.service.ts';

@Contract('projects')
export class ProjectsController implements ContractImplementation<'projects'> {
  constructor(private readonly projects: ProjectsService) {}

  get({ id }: ProjectIdInput) {
    return this.projects.get(id);
  }

  find({ id }: ProjectIdInput) {
    return this.projects.find(id);
  }

  list(input: ProjectPageInput) {
    return this.projects.list(input);
  }

  create(input: CreateProjectInput) {
    return this.projects.create(input);
  }

  rename(input: RenameProjectInput) {
    return this.projects.rename(input);
  }

  delete({ id }: ProjectIdInput) {
    return this.projects.delete(id);
  }

  setIcon(input: SetProjectIconInput) {
    return this.projects.setIcon(input);
  }

  setExam(input: SetExamInput) {
    return this.projects.setExam(input);
  }

  addNote(input: ProjectNoteInput) {
    return this.projects.addNote(input);
  }

  removeNote(input: ProjectNoteInput) {
    return this.projects.removeNote(input);
  }
}
