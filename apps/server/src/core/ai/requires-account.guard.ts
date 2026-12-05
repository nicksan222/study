import { Inject, Injectable, Optional } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { StudyError } from '../../api/errors.ts';
import { AI_CREDENTIALS } from './ai.tokens.ts';
import type { AiCredentials } from './ai.tokens.ts';

const requiresAccount = Reflector.createDecorator<boolean>();

/** Marks a controller or procedure that spends model work on the signed-in user's plan. */
export const RequiresAccount = () => requiresAccount(true);

/** Admits a call only while a ChatGPT account is signed in and has allowed Study to use its plan. */
@Injectable()
export class RequiresAccountGuard implements CanActivate {
  constructor(
    private readonly metadata: Reflector,
    @Optional() @Inject(AI_CREDENTIALS) private readonly credentials?: AiCredentials
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      !this.metadata.getAllAndOverride(requiresAccount, [context.getHandler(), context.getClass()])
    )
      return true;

    const account = await this.credentials?.account();

    if (!account?.refreshToken) throw new StudyError('auth', 'Sign in to ChatGPT to continue');

    if (!account.sharing) throw new StudyError('auth', 'Allow Study to use your ChatGPT plan');

    return true;
  }
}
