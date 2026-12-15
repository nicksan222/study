import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

import type {
  IntegrationImportKey,
  IntegrationImportsInput,
  PreviewIntegrationInput,
  StartIntegrationImportInput
} from './dto/integration-inputs.dto.ts';
import { IntegrationsService } from './integrations.service.ts';

@Contract('integrations')
export class IntegrationsController implements ContractImplementation<'integrations'> {
  constructor(private readonly integrations: IntegrationsService) {}

  providers() {
    return this.integrations.providers();
  }

  previewImport(@Input() input: PreviewIntegrationInput) {
    return this.integrations.previewImport(input);
  }

  startImport(@Input() input: StartIntegrationImportInput) {
    return this.integrations.startImport(input);
  }

  import(@Input() input: IntegrationImportKey) {
    return this.integrations.import(input);
  }

  imports(@Input() input: IntegrationImportsInput) {
    return this.integrations.imports(input);
  }

  cancelImport(@Input() input: IntegrationImportKey) {
    return this.integrations.cancelImport(input);
  }

  retryImport(@Input() input: IntegrationImportKey) {
    return this.integrations.retryImport(input);
  }
}
