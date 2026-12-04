import { applyDecorators, Inject, Injectable, Optional, UseGuards } from '@nestjs/common';
import type { CanActivate } from '@nestjs/common';
import { StudyError } from '@study/contracts';

import { AI_CREDENTIALS } from './ai.tokens.ts';
import type { AiCredentials } from './ai.tokens.ts';

/** Admits a call only while a ChatGPT account is signed in and has allowed Study to use its plan. */
@Injectable()
export class RequiresAccountGuard implements CanActivate {
  constructor(@Optional() @Inject(AI_CREDENTIALS) private readonly credentials?: AiCredentials) {}

  async canActivate(): Promise<boolean> {
    const account = await this.credentials?.account();

    if (!account?.refreshToken) throw new StudyError('auth', 'Sign in to ChatGPT to continue');

    if (!account.sharing) throw new StudyError('auth', 'Allow Study to use your ChatGPT plan');

    return true;
  }
}

/** Marks a controller or procedure that spends model work on the signed-in user's plan. */
export const RequiresAccount = () => applyDecorators(UseGuards(RequiresAccountGuard));
