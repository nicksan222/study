import { Module } from '@nestjs/common';

import { SourcesModule } from '../sources/sources.module.ts';
import { WorkflowsModule } from '../workflows/workflows.module.ts';
import { PagesController } from './pages.controller.ts';
import { PagesRepository } from './pages.repository.ts';
import { PagesService } from './pages.service.ts';
import { PageRetirementService } from './retirement/page-retirement.service.ts';
import { AssistantPagesTools } from './tools/assistant-pages.tool.ts';
import { PageTransformAgent } from './transforms/agents/page-transform.agent.ts';
import { PageTransformsRepository } from './transforms/page-transforms.repository.ts';
import { TransformWorkflow } from './transforms/workflows/transform.workflow.ts';

@Module({
  imports: [SourcesModule, WorkflowsModule],
  controllers: [PagesController],
  providers: [
    PagesService,
    PageRetirementService,
    PageTransformsRepository,
    PagesRepository,
    AssistantPagesTools,
    PageTransformAgent,
    TransformWorkflow
  ],
  exports: [PagesService, PageRetirementService]
})
export class PagesModule {}

export { AssistantPagesTools };
