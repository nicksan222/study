import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { RequestLogInterceptor } from './request-log.interceptor.ts';
import { UsageRepository } from './usage.repository.ts';
import { UsageService } from './usage.service.ts';

/** Model usage accounting, privacy-safe diagnostic metadata and the request log. */
@Module({
  providers: [
    UsageRepository,
    UsageService,
    { provide: APP_INTERCEPTOR, useClass: RequestLogInterceptor }
  ],
  exports: [UsageService]
})
export class ObservabilityModule {}
