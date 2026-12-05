import { Injectable } from '@nestjs/common';

import { allowsAiModel } from './model-policy.ts';

/** Which AI models Study may offer or run. */
@Injectable()
export class ModelPolicyService {
  /** Every identifier a model is known by must be allowed. */
  allows(...ids: readonly (string | undefined)[]): boolean {
    return allowsAiModel(...ids);
  }
}
