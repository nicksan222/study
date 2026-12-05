import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';

import { AuthModule } from './auth/auth.module.ts';
import { studyConfig } from './core/config/study-options.ts';
import type { StudyOptionsInput } from './core/config/study-options.ts';
import { CoreModule } from './core/core.module.ts';
import { IntegrationsModule } from './integrations/integrations.module.ts';
import { LearningModule } from './learning/learning.module.ts';
import { MaterialsModule } from './materials/materials.module.ts';
import { NotesModule } from './notes/notes.module.ts';
import { PagesModule } from './pages/pages.module.ts';
import { ProjectsModule } from './projects/projects.module.ts';
import { RecordingsModule } from './recordings/recordings.module.ts';
import { SettingsModule } from './settings/settings.module.ts';
import { SourcesModule } from './sources/sources.module.ts';
import { SystemModule } from './system/system.module.ts';
import { ThemesModule } from './themes/themes.module.ts';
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
    SettingsModule,
    SourcesModule,
    SystemModule,
    ThemesModule,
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
