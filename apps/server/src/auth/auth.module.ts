import { Global, Module } from '@nestjs/common';

import { AI_CREDENTIALS } from '../core/ai/ai.tokens.ts';
import { AuthAccountModule } from './account/auth-account.module.ts';
import { AuthController } from './auth.controller.ts';
import { AuthService } from './auth.service.ts';
import { SignInCallbackController } from './sign-in-callback.controller.ts';

/** Publishes the credential interface to model infrastructure and hosts the auth routes. */
@Global()
@Module({
  imports: [AuthAccountModule],
  controllers: [AuthController, SignInCallbackController],
  providers: [{ provide: AI_CREDENTIALS, useExisting: AuthService }],
  exports: [AI_CREDENTIALS]
})
export class AuthModule {}

export { AuthAccountModule };
