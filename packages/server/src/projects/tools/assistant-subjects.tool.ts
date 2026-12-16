import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import { AssistantTool } from '#core/ai';

import {
  createProjectInputSchema,
  projectIdInputSchema,
  renameProjectInputSchema,
  setExamInputSchema,
  setProjectIconInputSchema
} from '../dto/project-inputs.dto.ts';
import { projectPageInputSchema } from '../dto/project-page.dto.ts';
import type { ProjectPage } from '../dto/project-page.dto.ts';
import type { Project } from '../entities/project.entity.ts';
import { ProjectsService } from '../projects.service.ts';

/** Subjects the Assistant can list, read, create, rename, schedule and restyle. */
@Injectable()
export class AssistantSubjectsTools {
  constructor(private readonly projects: ProjectsService) {}

  @AssistantTool({
    name: 'list_subjects',
    description: 'List subjects, newest first. Follow next with before to retrieve every page.',
    inputSchema: projectPageInputSchema,
    mutates: false,
    when: 'Find subjects and resolve their exact IDs before changing them.',
    examples: ['What subjects do I have?'],
    limits: 'At most 100 per page. Never invent IDs; ask which subject when names are ambiguous.'
  })
  async listSubjects(input: z.infer<typeof projectPageInputSchema>): Promise<ProjectPage> {
    return this.projects.list(input);
  }

  @AssistantTool({
    name: 'read_subject',
    description: 'Read a subject by its exact ID.',
    inputSchema: projectIdInputSchema,
    mutates: false,
    when: 'Inspect a known subject, its icon or exam date.',
    examples: ['When is my biology exam?'],
    limits: 'Read IDs from list_subjects. Does not return the subject’s materials or notes.'
  })
  async readSubject({ id }: z.infer<typeof projectIdInputSchema>): Promise<Project> {
    return this.projects.get(id);
  }

  @AssistantTool({
    name: 'create_subject',
    description:
      'Create a subject, or reuse the earliest subject with the exact same trimmed name.',
    inputSchema: createProjectInputSchema,
    mutates: true,
    when: 'The user asks to create a new subject.',
    examples: ['Create a new subject called Biology.'],
    limits:
      'Name must be nonempty and at most 100 characters. Reuses an exact name so retrying does not create duplicates. Does not generate study content.'
  })
  async createSubject(input: z.infer<typeof createProjectInputSchema>): Promise<Project> {
    return this.projects.ensure(input);
  }

  @AssistantTool({
    name: 'rename_subject',
    description: 'Rename an existing subject.',
    inputSchema: renameProjectInputSchema,
    mutates: true,
    when: 'The user requests a subject name change.',
    examples: ['Rename Biology to Molecular Biology.'],
    limits: 'Resolve the exact ID first. Does not change linked content.'
  })
  async renameSubject(input: z.infer<typeof renameProjectInputSchema>): Promise<Project> {
    return this.projects.rename(input);
  }

  @AssistantTool({
    name: 'set_subject_exam',
    description: 'Set or clear the exam date of a subject.',
    inputSchema: setExamInputSchema,
    mutates: true,
    when: 'Schedule a subject’s exam date.',
    examples: ['Set my biology exam to 2027-01-20.'],
    limits:
      'Use a valid YYYY-MM-DD date or null to clear. Clarify an ambiguous date. Does not create calendar events or notifications.'
  })
  async setSubjectExam(input: z.infer<typeof setExamInputSchema>): Promise<Project> {
    return this.projects.setExam(input);
  }

  @AssistantTool({
    name: 'set_subject_icon',
    description: 'Change a subject’s icon and color.',
    inputSchema: setProjectIconInputSchema,
    mutates: true,
    when: 'Customize a subject’s visual identity.',
    examples: ['Give Biology a green icon.'],
    limits:
      'Use the schema’s supported icon variants and colors; read current state and preserve unspecified choices.'
  })
  async setSubjectIcon(input: z.infer<typeof setProjectIconInputSchema>): Promise<Project> {
    return this.projects.setIcon(input);
  }
}
