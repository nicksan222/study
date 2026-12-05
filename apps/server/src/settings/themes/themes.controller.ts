import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';

import type { SelectThemeInput, ThemeIdInput, ThemeJsonInput } from './dto/theme-inputs.dto.ts';
import type { ThemePageInput } from './dto/theme-page.dto.ts';
import { ThemesService } from './themes.service.ts';

@Contract('themes')
export class ThemesController implements ContractImplementation<'themes'> {
  constructor(private readonly themes: ThemesService) {}

  list(input: ThemePageInput) {
    return this.themes.list(input);
  }

  selectedTheme() {
    return this.themes.selectedTheme();
  }

  importTheme(input: ThemeJsonInput) {
    return this.themes.importTheme(input);
  }

  save(input: ThemeJsonInput) {
    return this.themes.save(input);
  }

  delete(input: ThemeIdInput) {
    return this.themes.delete(input);
  }

  select(input: SelectThemeInput) {
    return this.themes.select(input);
  }
}
