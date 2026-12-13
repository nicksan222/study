import { Injectable } from '@nestjs/common';

import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import type { SelectThemeInput, ThemeIdInput, ThemeJsonInput } from './dto/theme-inputs.dto.ts';
import type { ThemePage, ThemePageInput } from './dto/theme-page.dto.ts';
import type { ThemeFile } from './entities/theme-file.entity.ts';
import { parseThemeInput } from './support/parse-theme.ts';
import { ThemesRepository } from './themes.repository.ts';

/** Owns theme import, editing, deletion and selection. */
@BackupParticipant()
@Injectable()
export class ThemesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: ThemesRepository
  ) {}

  list(input: ThemePageInput): Promise<ThemePage> {
    return this.database.read((tx) => this.repository.page(tx, input));
  }

  theme(id: string): Promise<ThemeFile> {
    return this.database.read((tx) => this.repository.theme(tx, id));
  }

  selectedTheme(): Promise<string | null> {
    return this.database.read((tx) => this.repository.selected(tx));
  }

  importTheme(input: ThemeJsonInput): Promise<ThemeFile> {
    return this.saveTheme(input, false);
  }

  save(input: ThemeJsonInput): Promise<ThemeFile> {
    return this.saveTheme(input, true);
  }

  private async saveTheme({ json }: ThemeJsonInput, replace: boolean): Promise<ThemeFile> {
    const theme = parseThemeInput(json);

    return this.database.transaction(['themes'], (tx) => this.repository.save(tx, theme, replace));
  }

  async delete({ id }: ThemeIdInput): Promise<void> {
    await this.database.transaction(['themes'], async (tx) => {
      await this.repository.delete(tx, id);

      if ((await this.repository.selected(tx)) === id) await this.repository.select(tx, null);
    });
  }

  async select({ id }: SelectThemeInput): Promise<void> {
    await this.database.transaction(['themes'], async (tx) => {
      if (id !== null) await this.repository.theme(tx, id);

      await this.repository.select(tx, id);
    });
  }

  validateBackup(tx: Transaction): Promise<boolean> {
    return this.repository.valid(tx);
  }
}
