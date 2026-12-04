import { Module } from '@nestjs/common';

import { ThemesController } from './themes.controller.ts';
import { ThemesRepository } from './themes.repository.ts';
import { ThemesService } from './themes.service.ts';

@Module({
  controllers: [ThemesController],
  providers: [ThemesService, ThemesRepository],
  exports: [ThemesService]
})
export class ThemesModule {}
