import { Global, Module } from '@nestjs/common';
import { catalogEnvironment } from '@study/env';

import { STUDY_ENVIRONMENT } from '../study-options.ts';
import { withReleaseValues } from './release-environment.ts';

/** The process environment, over any values a release carries, behind the options left unset. */
@Global()
@Module({
  providers: [
    {
      provide: STUDY_ENVIRONMENT,
      useFactory: () => withReleaseValues(catalogEnvironment())
    }
  ],
  exports: [STUDY_ENVIRONMENT]
})
export class BunConfigModule {}
