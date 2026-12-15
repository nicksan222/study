import type { PipeTransform } from '@nestjs/common';

import type { ApiKeyInput } from '../dto/save-api-key.dto.ts';
import { apiKeyProviders } from '../support/api-key-providers.ts';

/** Accepts an API key only for a provider Study supports. */
export class ApiKeyInputPipe implements PipeTransform<ApiKeyInput, ApiKeyInput> {
  transform(input: ApiKeyInput): ApiKeyInput {
    apiKeyProviders.require(input.provider);

    return input;
  }
}
