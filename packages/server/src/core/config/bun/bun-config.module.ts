import { Global, Module } from '@nestjs/common';
import { optionalEnvironment } from '@study/env';

import { STUDY_ENVIRONMENT } from '../study-options.ts';

/** The process environment behind the options the caller leaves unset. */
@Global()
@Module({
  providers: [
    {
      provide: STUDY_ENVIRONMENT,
      useFactory: () => ({
        STUDY_DATABASE: optionalEnvironment('STUDY_DATABASE'),
        STUDY_DROPBOX_APP_KEY: optionalEnvironment('STUDY_DROPBOX_APP_KEY'),
        STUDY_MODEL_UPDATE_NOTICES: optionalEnvironment('STUDY_MODEL_UPDATE_NOTICES')
      })
    }
  ],
  exports: [STUDY_ENVIRONMENT]
})
export class BunConfigModule {}
