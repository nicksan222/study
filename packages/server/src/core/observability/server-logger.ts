import { ConsoleLogger } from '@nestjs/common';
import type { LogLevel } from '@nestjs/common';

/** The desktop parent reserves the server's stdout for readiness. */
export class ServerLogger extends ConsoleLogger {
  constructor(logLevels?: LogLevel[]) {
    super({
      json: true,
      logLevels,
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
