import { Injectable, Logger } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { tap } from 'rxjs';

import { classifyError } from '../errors/classify-error.ts';

/**
 * Logs each handled call with its duration and, on failure, its public failure kind. Payloads and
 * error messages from unknown causes stay out of the log.
 */
@Injectable()
export class RequestLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Request');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const name = `${context.getClass().name}.${context.getHandler().name}`;
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);

    return next.handle().pipe(
      tap({
        complete: () => this.logger.debug(`${name} ${elapsed()}ms`),
        error: (error: unknown) => {
          const { kind } = classifyError(error);
          const line = `${name} failed ${kind} ${elapsed()}ms`;

          if (kind === 'internal')
            this.logger.error(line, error instanceof Error ? error.stack : undefined);
          else this.logger.warn(line);
        }
      })
    );
  }
}
