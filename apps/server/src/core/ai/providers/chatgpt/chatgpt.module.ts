import { Module } from '@nestjs/common';

import { ChatGptCatalog } from './chatgpt-catalog.service.ts';
import { ChatGptSession } from './chatgpt-session.service.ts';

/** The signed-in ChatGPT plan: its access token and the models it offers. */
@Module({
  providers: [ChatGptSession, ChatGptCatalog],
  exports: [ChatGptSession, ChatGptCatalog]
})
export class ChatGptModule {}
