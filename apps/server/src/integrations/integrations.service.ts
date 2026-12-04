import { Injectable } from '@nestjs/common';
import type {
  ErrorKind,
  IntegrationImport,
  IntegrationImportId,
  IntegrationImportKey,
  IntegrationImportsInput,
  IntegrationProvider,
  PreviewIntegrationInput,
  StartIntegrationImportInput
} from '@study/contracts';

export interface ImportAttempt {
  readonly id: IntegrationImportId;
  readonly attempt: number;
}

export interface ImportItemPublication extends ImportAttempt {
  readonly key: string;
}

export interface ImportSettlement extends ImportAttempt {
  readonly errorKind: ErrorKind | null;
  readonly key?: string;
}

@Injectable()
export class IntegrationsService {
  providers(): IntegrationProvider[] {
    throw new Error('Not implemented');
  }

  previewImport(_input: PreviewIntegrationInput): IntegrationImport {
    throw new Error('Not implemented');
  }

  startImport(_input: StartIntegrationImportInput): IntegrationImport {
    throw new Error('Not implemented');
  }

  import(_input: IntegrationImportKey): IntegrationImport {
    throw new Error('Not implemented');
  }

  imports(_input: IntegrationImportsInput): IntegrationImport[] {
    throw new Error('Not implemented');
  }

  cancelImport(_input: IntegrationImportKey): IntegrationImport {
    throw new Error('Not implemented');
  }

  retryImport(_input: IntegrationImportKey): IntegrationImport {
    throw new Error('Not implemented');
  }

  reserveImport(_input: ImportAttempt): IntegrationImport {
    throw new Error('Not implemented');
  }

  publishImportItem(_input: ImportItemPublication): IntegrationImport {
    throw new Error('Not implemented');
  }

  settleImport(_input: ImportSettlement): IntegrationImport {
    throw new Error('Not implemented');
  }
}
