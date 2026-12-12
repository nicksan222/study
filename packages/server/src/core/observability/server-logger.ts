import { ConsoleLogger } from '@nestjs/common';
import type { LogLevel } from '@nestjs/common';

import { serverLogLevels } from '../config/study-options.ts';

/** The desktop parent reserves the server's stdout for readiness. */
export class ServerLogger extends ConsoleLogger {
  constructor() {
    super({
      json: true,
      logLevels: serverLogLevels(),
      redact: ['authorization', 'password', 'accessToken', 'refreshToken', 'appSecret']
    });
  }

  protected override printMessages(
    messages: unknown[],
    context?: string,
    level?: LogLevel,
    _stream?: 'stdout' | 'stderr',
    stack?: unknown,
    params?: Record<string, unknown>
  ): void {
    super.printMessages(messages, context, level, 'stderr', stack, params);
  }
}
