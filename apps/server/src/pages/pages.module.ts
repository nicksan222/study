import { Module } from '@nestjs/common';
import { PagesController } from './pages.controller.ts';
import { PagesService } from './pages.service.ts';
import { PagesRepository } from './pages.repository.ts';

@Module({
  controllers: [PagesController],
  providers: [PagesService, PagesRepository]
})
export class PagesModule {}
