import { Global, Module } from '@nestjs/common';
import { catalogEnvironment } from '@study/env';

import { STUDY_ENVIRONMENT } from '../study-options.ts';

/** The process environment behind the options the caller leaves unset. */
@Global()
@Module({
  providers: [
    {
      provide: STUDY_ENVIRONMENT,
      useFactory: catalogEnvironment
    }
  ],
  exports: [STUDY_ENVIRONMENT]
})
export class BunConfigModule {}
