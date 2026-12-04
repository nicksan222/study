import { Catch, HttpException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { ErrorKind } from '@study/contracts';

import { classifyError, httpStatusOf } from '../errors/classify-error.ts';

const kindByStatus: Partial<Record<number, ErrorKind>> = {
  400: 'invalid_input',
  401: 'auth',
  403: 'auth',
  404: 'not_found',
  429: 'rate_limited',
  503: 'transient'
};

interface Response {
  readonly headersSent: boolean;
  status(code: number): { json(body: unknown): void };
}

/** Every HTTP failure outside oRPC is a public `Failure` body. */
@Catch()
export class StudyErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') return;

    const response = host.switchToHttp().getResponse<Response>();

    if (response.headersSent) return;

    const status = exception instanceof HttpException ? exception.getStatus() : undefined;
    const failure =
      status === undefined
        ? classifyError(exception)
        : {
            kind: kindByStatus[status] ?? 'internal',
            message: exception instanceof HttpException ? exception.message : '',
            retryAfterMs: null
          };

    response.status(status ?? httpStatusOf(failure.kind)).json(failure);
  }
}
