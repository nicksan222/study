import { Module } from '@nestjs/common';

import { PagesController } from './pages.controller.ts';
import { PagesRepository } from './pages.repository.ts';
import { PagesService } from './pages.service.ts';

@Module({
  controllers: [PagesController],
  providers: [PagesService, PagesRepository],
  exports: [PagesService]
})
export class PagesModule {}
