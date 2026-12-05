import { Inject, Injectable, Optional } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StudyError } from '@study/contracts';

import { AI_CREDENTIALS } from './ai.tokens.ts';
import type { AiCredentials } from './ai.tokens.ts';

const accountRequired = Reflector.createDecorator<boolean>();

/** Marks a controller or procedure that spends model work on the signed-in user's plan. */
export const RequiresAccount = () => accountRequired(true);

/** Admits a call only while a ChatGPT account is signed in and has allowed Study to use its plan. */
@Injectable()
export class RequiresAccountGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() @Inject(AI_CREDENTIALS) private readonly credentials?: AiCredentials
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride(accountRequired, [
      context.getHandler(),
      context.getClass()
    ]);

    if (!required) return true;

    const account = await this.credentials?.account();

    if (!account?.refreshToken) throw new StudyError('auth', 'Sign in to ChatGPT to continue');

    if (!account.sharing) throw new StudyError('auth', 'Allow Study to use your ChatGPT plan');

    return true;
  }
}
