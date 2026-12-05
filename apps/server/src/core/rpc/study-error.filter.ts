import { Catch, HttpException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

import { classifyError, httpStatusOf } from '../errors/classify-error.ts';

/** Every HTTP failure outside oRPC is a public `Failure` body. */
@Catch()
export class StudyErrorFilter implements ExceptionFilter {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') return;

    const response: unknown = host.switchToHttp().getResponse();
    const { httpAdapter } = this.adapterHost;

    if (httpAdapter.isHeadersSent(response)) return;

    const failure = classifyError(exception);
    const status =
      exception instanceof HttpException ? exception.getStatus() : httpStatusOf(failure.kind);

    httpAdapter.reply(response, failure, status);
  }
}
