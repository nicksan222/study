import type {
  SelectThemeInput,
  ThemeIdInput,
  ThemeJsonInput,
  ThemePageInput
} from '@study/contracts';

import { Contract } from '../core/rpc/contract.decorator.ts';
import type { ContractImplementation } from '../core/rpc/contract.decorator.ts';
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
