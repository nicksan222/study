import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ThemeFailure } from '@study/contracts';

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
