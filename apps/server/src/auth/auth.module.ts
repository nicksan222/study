import { Global, Module } from '@nestjs/common';

import { AI_CREDENTIALS } from '../core/ai/ai.tokens.ts';
import { AuthController } from './auth.controller.ts';
import { AuthRepository } from './auth.repository.ts';
import { AuthService } from './auth.service.ts';
import { SignInCallbackController } from './sign-in-callback.controller.ts';

/** Global so model work everywhere runs on the saved account through `AI_CREDENTIALS`. */
@Global()
@Module({
  controllers: [AuthController, SignInCallbackController],
  providers: [AuthService, AuthRepository, { provide: AI_CREDENTIALS, useExisting: AuthService }],
  exports: [AuthService, AI_CREDENTIALS]
})
export class AuthModule {}
