import { Injectable } from '@nestjs/common';
import type {
  SelectThemeInput,
  ThemeFile,
  ThemeIdInput,
  ThemeJsonInput,
  ThemePage,
  ThemePageInput
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

@Injectable()
export class ThemesService {
  list(input: ThemePageInput): ThemePage {
    throw new Error('Not implemented');
  }

  theme(id: string): ThemeFile {
    throw new Error('Not implemented');
  }

  selectedTheme(): string | null {
    throw new Error('Not implemented');
  }

  importTheme(input: ThemeJsonInput): ThemeFile {
    throw new Error('Not implemented');
  }

  save(input: ThemeJsonInput): ThemeFile {
    throw new Error('Not implemented');
  }

  delete(input: ThemeIdInput): void {
    throw new Error('Not implemented');
  }

  select(input: SelectThemeInput): void {
    throw new Error('Not implemented');
  }

  validateBackup(tx: Transaction): boolean {
    throw new Error('Not implemented');
  }
}
