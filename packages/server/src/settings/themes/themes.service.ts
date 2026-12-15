import { Injectable } from '@nestjs/common';
import { parseTheme } from '@study/theme';

import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import { invalidThemeFile } from '../errors.ts';
import type { SelectThemeInput, ThemeIdInput, ThemeJsonInput } from './dto/theme-inputs.dto.ts';
import type { ThemePage, ThemePageInput } from './dto/theme-page.dto.ts';
import type { ThemeFile } from './entities/theme-file.entity.ts';
import { ThemesRepository } from './themes.repository.ts';

/** Owns theme import, editing, deletion and selection. */
@BackupParticipant()
@Injectable()
export class ThemesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: ThemesRepository
  ) {}

  list(input: ThemePageInput): ThemePage {
    return this.database.read((tx) => this.repository.page(tx, input));
  }

  theme(id: string): ThemeFile {
    return this.database.read((tx) => this.repository.theme(tx, id));
  }

  selectedTheme(): string | null {
    return this.database.read((tx) => this.repository.selected(tx));
  }

  importTheme({ json }: ThemeJsonInput): ThemeFile {
    const theme = this.parse(json);

    return this.database.transaction(['themes'], (tx) => this.repository.save(tx, theme, false));
  }

  save({ json }: ThemeJsonInput): ThemeFile {
    const theme = this.parse(json);

    return this.database.transaction(['themes'], (tx) => this.repository.save(tx, theme, true));
  }

  delete({ id }: ThemeIdInput): void {
    this.database.transaction(['themes'], (tx) => {
      this.repository.delete(tx, id);

      if (this.repository.selected(tx) === id) this.repository.select(tx, null);
    });
  }

  select({ id }: SelectThemeInput): void {
    this.database.transaction(['themes'], (tx) => {
      if (id !== null) this.repository.theme(tx, id);

      this.repository.select(tx, id);
    });
  }

  validateBackup(tx: Transaction): boolean {
    return this.repository.valid(tx);
  }

  /** A theme file's JSON, read with the shared theme rules. */
  private parse(json: string) {
    try {
      return parseTheme(json);
    } catch (cause) {
      throw invalidThemeFile(cause);
    }
  }
}
