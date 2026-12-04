import { Module } from '@nestjs/common';

import { ZzscratchThingRepository } from './zzscratch-thing.repository.ts';
import { ZzscratchThingWorkflow } from './zzscratch-thing.workflow.ts';
import { ZzscratchThingAgent } from './zzscratch-thing.agent.ts';
import { ZzscratchThingTool } from './zzscratch-thing.tool.ts';

@Module({
  providers: [ZzscratchThingRepository, ZzscratchThingWorkflow, ZzscratchThingAgent, ZzscratchThingTool]
})
export class ZzscratchModule {}
