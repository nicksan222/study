import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { STUDY_OPTIONS, studyOptions, validateEnvironment } from './study-options.ts';
import type { StudyEnvironment, StudyOptionsInput } from './study-options.ts';

/**
 * The typed process configuration, injected as `STUDY_OPTIONS`. `@nestjs/config` reads and
 * validates the environment once; explicit options, as tests pass them, take precedence.
 */
@Module({})
export class StudyConfigModule {
  static forRoot(options: StudyOptionsInput = {}): DynamicModule {
    return {
      module: StudyConfigModule,
      global: true,
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, cache: true, validate: validateEnvironment })
      ],
      providers: [
        {
          provide: STUDY_OPTIONS,
          inject: [ConfigService],
          useFactory: (config: ConfigService<StudyEnvironment, true>) =>
            studyOptions(options, {
              STUDY_DATABASE: config.get('STUDY_DATABASE', { infer: true }),
              STUDY_MODEL_UPDATE_NOTICES: config.get('STUDY_MODEL_UPDATE_NOTICES', { infer: true })
            })
        }
      ],
      exports: [STUDY_OPTIONS, ConfigModule]
    };
  }
}
