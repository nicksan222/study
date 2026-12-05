import { Module } from '@nestjs/common';

import { ThemesController } from './themes.controller.ts';
import { ThemesRepository } from './themes.repository.ts';
import { ThemesService } from './themes.service.ts';
import { AssistantThemesTools } from './tools/assistant-themes.tool.ts';

@Module({
  controllers: [ThemesController],
  providers: [ThemesService, ThemesRepository, AssistantThemesTools],
  exports: [ThemesService]
})
export class ThemesModule {}

export { AssistantThemesTools };
