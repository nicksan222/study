import { Module } from '@nestjs/common';
import type { DynamicModule, Type } from '@nestjs/common';

import { AuthModule } from '#auth';
import { CoreModule } from '#core';
import { studyConfig } from '#core/config';
import type { StudyOptionsInput } from '#core/config';
import { IntegrationsModule } from '#integrations';
import { LearningModule } from '#learning';
import { MaterialsModule } from '#materials';
import { NotesModule } from '#notes';
import { PagesModule } from '#pages';
import { ProjectsModule } from '#projects';
import { RecordingsModule } from '#recordings';
import { SettingsModule } from '#settings';
import { ShortsModule } from '#shorts';
import { SourcesModule } from '#sources';
import { SyncModule } from '#sync';
import { SystemModule } from '#system';
import { VoiceModule } from '#voice';
import { WorkflowsModule } from '#workflows';

@Module({
  imports: [
    CoreModule,
    AuthModule,
    IntegrationsModule,
    LearningModule,
    MaterialsModule,
    NotesModule,
    PagesModule,
    ProjectsModule,
    RecordingsModule,
    SettingsModule,
    ShortsModule,
    SourcesModule,
    SyncModule,
    SystemModule,
    VoiceModule,
    WorkflowsModule
  ]
})
export class AppModule {
  /**
   * `host` is the global module implementing every host port for the runtime the application
   * starts in. Options not given here come from the validated process environment.
   */
  static forRoot(options: StudyOptionsInput, host: Type, observe?: DynamicModule): DynamicModule {
    return {
      module: AppModule,
      imports: [studyConfig(options), host, ...(observe ? [observe] : [])]
    };
  }
}
