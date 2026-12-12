import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';

import { CoreModule } from '#core';
import { studyConfig } from '#core/config/study-options';
import type { StudyOptionsInput } from '#core/config/study-options';

import { AuthModule } from './auth/auth.module.ts';
import { IntegrationsModule } from './integrations/integrations.module.ts';
import { LearningModule } from './learning/learning.module.ts';
import { MaterialsModule } from './materials/materials.module.ts';
import { NotesModule } from './notes/notes.module.ts';
import { PagesModule } from './pages/pages.module.ts';
import { ProjectsModule } from './projects/projects.module.ts';
import { RecordingPostModule } from './recordings/posting/recording-post.module.ts';
import { RecordingsModule } from './recordings/recordings.module.ts';
import { SettingsModule } from './settings/settings.module.ts';
import { SourcesModule } from './sources/sources.module.ts';
import { SystemModule } from './system/system.module.ts';
import { VoiceModule } from './voice/voice.module.ts';
import { WorkflowsModule } from './workflows/workflows.module.ts';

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
    RecordingPostModule,
    SettingsModule,
    SourcesModule,
    SystemModule,
    VoiceModule,
    WorkflowsModule
  ]
})
export class AppModule {
  /** Options not given here come from the validated process environment. */
  static forRoot(options: StudyOptionsInput = {}, observe?: DynamicModule): DynamicModule {
    return { module: AppModule, imports: [studyConfig(options), ...(observe ? [observe] : [])] };
  }
}
