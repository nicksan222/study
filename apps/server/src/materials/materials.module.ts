import { Module } from '@nestjs/common';

import { MaterialsController } from './materials.controller.ts';
import { MaterialsRepository } from './materials.repository.ts';
import { MaterialsService } from './materials.service.ts';

@Module({
  controllers: [MaterialsController],
  providers: [MaterialsService, MaterialsRepository]
})
export class MaterialsModule {}
