import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

import type { SelectThemeInput, ThemeIdInput, ThemeJsonInput } from './dto/theme-inputs.dto.ts';
import type { ThemePageInput } from './dto/theme-page.dto.ts';
import { ThemesService } from './themes.service.ts';

@Contract('themes')
export class ThemesController implements ContractImplementation<'themes'> {
  constructor(private readonly themes: ThemesService) {}

  list(@Input() input: ThemePageInput) {
    return this.themes.list(input);
  }

  selectedTheme() {
    return this.themes.selectedTheme();
  }

  importTheme(@Input() input: ThemeJsonInput) {
    return this.themes.importTheme(input);
  }

  save(@Input() input: ThemeJsonInput) {
    return this.themes.save(input);
  }

  delete(@Input() input: ThemeIdInput) {
    return this.themes.delete(input);
  }

  select(@Input() input: SelectThemeInput) {
    return this.themes.select(input);
  }
}
