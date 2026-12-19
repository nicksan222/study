import { Global, Module } from '@nestjs/common';

import { SignInCallbackListener } from '../providers/chatgpt/signin-callback-listener.ts';
import { BunSignInCallbackListener } from './bun-signin-callback-listener.ts';

/** The Bun implementations of the host ports `#core/ai` declares. */
@Global()
@Module({
  providers: [{ provide: SignInCallbackListener, useClass: BunSignInCallbackListener }],
  exports: [SignInCallbackListener]
})
export class BunAiModule {}
