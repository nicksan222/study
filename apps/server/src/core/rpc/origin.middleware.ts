import { Inject, Injectable } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';

import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { openApiPrefix } from './openapi-document.ts';

interface Request {
  readonly headers: { readonly origin?: string };
  readonly originalUrl: string;
  readonly socket: { readonly localAddress?: string; readonly localPort?: number };
}

interface Response {
  status(code: number): { end(): void };
}

/** Restricts browser calls to configured clients and the loopback Swagger UI. */
@Injectable()
export class OriginMiddleware implements NestMiddleware {
  private readonly origins: ReadonlySet<string>;

  constructor(@Inject(STUDY_OPTIONS) options: StudyOptions) {
    this.origins = new Set(options.allowedOrigins);
  }

  use(request: Request, response: Response, next: () => void): void {
    const origin = request.headers.origin;

    if (origin && !this.origins.has(origin) && !openApiOrigin(request, origin)) {
      response.status(403).end();

      return;
    }

    next();
  }
}

function openApiOrigin(request: Request, origin: string): boolean {
  const { localAddress, localPort } = request.socket;

  return (
    request.originalUrl.startsWith(openApiPrefix + '/') &&
    localAddress === '127.0.0.1' &&
    localPort !== undefined &&
    origin === `http://127.0.0.1:${localPort}`
  );
}
