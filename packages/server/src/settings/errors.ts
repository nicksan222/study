import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import { StudyError } from '../api/errors.ts';
import type { StudyErrorOptions } from '../api/errors.ts';
import type { ThemeFailure } from './themes/support/theme-failure.shared.ts';

export function invalidConfiguration(message: string, options?: StudyErrorOptions) {
  return new StudyError('config', message, options);
}

export function invalidInput(message: string, options?: StudyErrorOptions) {
  return new StudyError('invalid_input', message, options);
}

export function temporarilyUnavailable(message: string, options?: StudyErrorOptions) {
  return new StudyError('transient', message, options);
}

export function invalidThemeFile(cause: unknown) {
  return invalidInput('Invalid theme file', {
    cause,
    reason: 'themes.invalid_file' satisfies ThemeFailure['reason']
  });
}

export function themeNotFound() {
  return new NotFoundException('Theme not found', {
    description: 'themes.not_found' satisfies ThemeFailure['reason']
  });
}

export function themeWriteConflict() {
  return new ConflictException('Theme already exists or is protected', {
    description: 'themes.write_conflict' satisfies ThemeFailure['reason']
  });
}

export function readOnlyTheme() {
  return new BadRequestException('Built-in theme is read-only', {
    description: 'themes.read_only' satisfies ThemeFailure['reason']
  });
}

export function credentialsRejected(message: string, options?: StudyErrorOptions) {
  return new StudyError('auth', message, options);
}

/** The remote holds an upload this device has not downloaded; only a confirmed overwrite replaces it. */
export function tursoUploadConflict() {
  return invalidInput('The Turso database holds an upload this device has not downloaded', {
    reason: 'turso.upload_conflict'
  });
}

export function notFound(message: string, options?: StudyErrorOptions) {
  return new StudyError('not_found', message, options);
}
