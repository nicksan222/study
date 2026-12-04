import { Module } from '@nestjs/common';
import { ThemesController } from './themes.controller.ts';
import { ThemesService } from './themes.service.ts';
import { ThemesRepository } from './themes.repository.ts';

@Module({
  controllers: [ThemesController],
  providers: [ThemesService, ThemesRepository]
})
export class ThemesModule {}
