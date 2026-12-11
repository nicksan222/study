import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';

/** Provides the original request target, including the unmodified query string. */
export const RequestUrl = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<{ readonly originalUrl: string }>().originalUrl
);
