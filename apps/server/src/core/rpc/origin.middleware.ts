import { Inject, Injectable } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';

import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';

interface Request {
  readonly headers: { readonly origin?: string };
}

interface Response {
  status(code: number): { end(): void };
}

/** Browsers send `Origin`; only the desktop shell and the development client may call. */
@Injectable()
export class OriginMiddleware implements NestMiddleware {
  private readonly origins: ReadonlySet<string>;

  constructor(@Inject(STUDY_OPTIONS) options: StudyOptions) {
    this.origins = new Set(options.allowedOrigins);
  }

  use(request: Request, response: Response, next: () => void): void {
    const origin = request.headers.origin;

    if (origin && !this.origins.has(origin)) {
      response.status(403).end();

      return;
    }

    next();
  }
}
