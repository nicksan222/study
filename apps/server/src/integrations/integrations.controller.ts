import type {
  IntegrationImportKey,
  IntegrationImportsInput,
  PreviewIntegrationInput,
  StartIntegrationImportInput
} from '@study/contracts';

import { Contract } from '../core/rpc/contract.decorator.ts';
import type { ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { IntegrationsService } from './integrations.service.ts';

@Contract('integrations')
export class IntegrationsController implements ContractImplementation<'integrations'> {
  constructor(private readonly integrations: IntegrationsService) {}

  providers() {
    return this.integrations.providers();
  }

  previewImport(input: PreviewIntegrationInput) {
    return this.integrations.previewImport(input);
  }

  startImport(input: StartIntegrationImportInput) {
    return this.integrations.startImport(input);
  }

  import(input: IntegrationImportKey) {
    return this.integrations.import(input);
  }

  imports(input: IntegrationImportsInput) {
    return this.integrations.imports(input);
  }

  cancelImport(input: IntegrationImportKey) {
    return this.integrations.cancelImport(input);
  }

  retryImport(input: IntegrationImportKey) {
    return this.integrations.retryImport(input);
  }
}
