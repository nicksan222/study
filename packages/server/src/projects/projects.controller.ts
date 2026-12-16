import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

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

  get(@Input() { id }: ProjectIdInput) {
    return this.projects.get(id);
  }

  find(@Input() { id }: ProjectIdInput) {
    return this.projects.find(id);
  }

  list(@Input() input: ProjectPageInput) {
    return this.projects.list(input);
  }

  create(@Input() input: CreateProjectInput) {
    return this.projects.create(input);
  }

  rename(@Input() input: RenameProjectInput) {
    return this.projects.rename(input);
  }

  delete(@Input() { id }: ProjectIdInput) {
    return this.projects.delete(id);
  }

  setIcon(@Input() input: SetProjectIconInput) {
    return this.projects.setIcon(input);
  }

  setExam(@Input() input: SetExamInput) {
    return this.projects.setExam(input);
  }

  addNote(@Input() input: ProjectNoteInput) {
    return this.projects.addNote(input);
  }

  removeNote(@Input() input: ProjectNoteInput) {
    return this.projects.removeNote(input);
  }
}
