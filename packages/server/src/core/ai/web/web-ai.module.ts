import { Global, Module } from '@nestjs/common';

import { SignInCallbackListener } from '../providers/chatgpt/signin-callback-listener.ts';
import { WebSignInCallbackListener } from './web-signin-callback-listener.ts';

/** The browser implementation of the host port `#core/ai` declares. */
@Global()
@Module({
  providers: [{ provide: SignInCallbackListener, useClass: WebSignInCallbackListener }],
  exports: [SignInCallbackListener]
})
export class WebAiModule {}
