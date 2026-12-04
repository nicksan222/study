import { Module } from '@nestjs/common';
import { SettingsController } from './settings.controller.ts';
import { SettingsService } from './settings.service.ts';
import { SettingsRepository } from './settings.repository.ts';

@Module({
  controllers: [SettingsController],
  providers: [SettingsService, SettingsRepository]
})
export class SettingsModule {}
