import { Injectable } from '@nestjs/common';

import { StudyError } from '../api/errors.ts';
import { previewIntegrationInputSchema } from './dto/integration-inputs.dto.ts';
import type { PreviewIntegrationInput } from './dto/integration-inputs.dto.ts';
import type { IntegrationProvider } from './entities/integration-provider.entity.ts';
import * as featureErrors from './errors.ts';
import { integrationProvider, integrationProviders } from './support/provider-registry.ts';

/** Validates incoming provider content and prepares a plan before import state is written. */
@Injectable()
export class IntegrationImportPlanningService {
  providers(): IntegrationProvider[] {
    return integrationProviders();
  }

  preview(input: PreviewIntegrationInput) {
    const parsed = previewIntegrationInputSchema.safeParse(input);

    if (!parsed.success)
      throw featureErrors.invalidInput('Invalid integration import', { cause: parsed.error });

    const { providerId, sourceKey } = parsed.data;
    const capability = integrationProvider(providerId).capabilities.import;

    if (!capability) throw featureErrors.unsupported();

    try {
      return { providerId, sourceKey, plan: capability.plan(parsed.data) };
    } catch (cause) {
      if (cause instanceof StudyError) throw cause;

      throw featureErrors.invalidInput('Invalid integration content', { cause });
    }
  }
}
