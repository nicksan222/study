import { Module } from '@nestjs/common';

import { ChatGptModule } from '../../core/ai/providers/chatgpt/chatgpt.module.ts';
import { AuthRepository } from '../auth.repository.ts';
import { AuthService } from '../auth.service.ts';

/** Authentication operations are available to features that import their provider module. */
@Module({
  imports: [ChatGptModule],
  providers: [AuthService, AuthRepository],
  exports: [AuthService]
})
export class AuthAccountModule {}
