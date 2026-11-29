/** @file Composes integrations application operations behind the feature boundary. */

import { integrationProviders } from '@study/integrations';
import { defineService, useStore } from '@study/server';
import { Effect } from 'effect';

import { IntegrationImportsStore } from '#server/features/integrations/store/index';

import { cancelImport } from './cancel-import.ts';
import type { ImportKey } from './import-state.ts';
import { previewImport } from './preview-import.ts';
import { publishImportItem } from './publish-import-item.ts';
import { reserveImport } from './reserve-import.ts';
import { retryImport } from './retry-import.ts';
import { settleImport } from './settle-import.ts';
import { startImport } from './start-import.ts';

export const Integrations = defineService('study/Integrations', function* () {
  const imports = yield* useStore(IntegrationImportsStore);

  return {
    providers: () => Effect.sync(integrationProviders),
    previewImport,
    import: (input: ImportKey) => imports.integrationImport(input.id),
    imports: imports.integrationImports,
    startImport,
    cancelImport,
    retryImport,
    reserveImport,
    publishImportItem,
    settleImport
  };
});
