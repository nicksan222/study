import { Module } from '@nestjs/common';

import { ChatGptCatalog } from './chatgpt-catalog.service.ts';
import { ChatGptSession } from './chatgpt-session.service.ts';
import { ChatGptSignInService } from './chatgpt-signin.service.ts';

/** The ChatGPT plan: signing in, its access token and the models it offers. */
@Module({
  providers: [ChatGptSession, ChatGptCatalog, ChatGptSignInService],
  exports: [ChatGptSession, ChatGptCatalog, ChatGptSignInService]
})
export class ChatGptModule {}
