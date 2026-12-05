import { Module } from '@nestjs/common';

import { ProjectsController } from './projects.controller.ts';
import { ProjectsRepository } from './projects.repository.ts';
import { ProjectsService } from './projects.service.ts';
import { AssistantSubjectsTools } from './tools/assistant-subjects.tool.ts';

@Module({
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectsRepository, AssistantSubjectsTools],
  exports: [ProjectsService]
})
export class ProjectsModule {}

export { AssistantSubjectsTools };
