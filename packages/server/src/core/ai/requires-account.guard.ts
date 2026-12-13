import { Inject, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { StudyError } from '../../api/errors.ts';
import type { ModelTier } from '../../settings/entities/llm-settings.entity.ts';
import { AI_CREDENTIALS, AI_PREFERENCES, hasUsableModelGrant } from './ai.tokens.ts';
import type { AiCredentials, AiPreferences } from './ai.tokens.ts';

const requiresAccount = Reflector.createDecorator<ModelTier>();

/** Declares the model tier required by a controller or procedure. */
export const RequiresAccount = (tier: ModelTier = 'medium') => requiresAccount(tier);

/** Requires a configured key for an explicitly selected tier or a usable account grant. */
@Injectable()
export class RequiresAccountGuard implements CanActivate {
  constructor(
    private readonly metadata: Reflector,
    @Inject(AI_CREDENTIALS) private readonly credentials: AiCredentials,
    @Inject(AI_PREFERENCES) private readonly preferences: AiPreferences
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const tier = this.metadata.getAllAndOverride(requiresAccount, [
      context.getHandler(),
      context.getClass()
    ]);

    if (!tier || (await this.preferences.selectedKey(tier))) return true;

    const account = await this.credentials.account();

    if (account?.modelGrant) {
      if (hasUsableModelGrant(account)) return true;

      throw new StudyError('auth', 'Sign in to the model provider again');
    }

    if (!account?.refreshToken) throw new StudyError('auth', 'Sign in to ChatGPT to continue');

    if (!account.sharing) throw new StudyError('auth', 'Allow Study to use your ChatGPT plan');

    return true;
  }
}
