import { Injectable, Module } from '@nestjs/common';

import { StudyError } from '../../api/errors.ts';

const disabled = /(?:^|[^a-z])astra(?=[^a-z]|$)|^openrouter\/auto$/i;

/** Which AI models Study may offer or run. Every identifier a model is known by must be allowed. */
@Injectable()
export class ModelPolicyService {
  allows(...ids: readonly (string | undefined)[]): boolean {
    return ids.every((id) => id === undefined || !disabled.test(id));
  }

  /** Refuses to run a model the policy disables. */
  require(...ids: readonly (string | undefined)[]): void {
    if (!this.allows(...ids)) throw new StudyError('unsupported', 'AI model is disabled');
  }
}

/** The model policy, shared by the ChatGPT plan and the model runner. */
@Module({ providers: [ModelPolicyService], exports: [ModelPolicyService] })
export class ModelPolicyModule {}
