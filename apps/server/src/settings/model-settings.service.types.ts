import type { ModelSuggestions, ModelUpdate } from './entities/model-update.entity.ts';
import type { ModelCatalog } from './model-selection.service.types.ts';
import type { CatalogIdentities } from './settings.repository.types.ts';

export interface CatalogRefresh {
  readonly catalog: ModelCatalog;
  readonly recommendations: readonly ModelUpdate[];
  readonly suggestions: ModelSuggestions;
  readonly identities: CatalogIdentities;
  readonly chatAccount: string | null;
}
