import { Module } from '@nestjs/common';

import { ModelPolicyModule } from '../../model-policy.service.ts';
import { ChatGptCatalog } from './chatgpt-catalog.service.ts';
import { ChatGptSession } from './chatgpt-session.service.ts';
import { ChatGptSignInService } from './chatgpt-signin.service.ts';

/** The ChatGPT plan: signing in, its access token and the models it offers. */
@Module({
  imports: [ModelPolicyModule],
  providers: [ChatGptSession, ChatGptCatalog, ChatGptSignInService],
  exports: [ChatGptSession, ChatGptCatalog, ChatGptSignInService]
})
export class ChatGptModule {}
