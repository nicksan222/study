import type { PipeTransform } from '@nestjs/common';

import { requireAiProvider } from '../auth.service.ts';
import type { ApiKeyInput } from '../dto/save-api-key.dto.ts';

/** Accepts an API key only for a provider Study supports. */
export class ApiKeyInputPipe implements PipeTransform<ApiKeyInput, ApiKeyInput> {
  transform(input: ApiKeyInput): ApiKeyInput {
    requireAiProvider(input.provider);

    return input;
  }
}
