import { Module } from '@nestjs/common';

import { AuthController } from './auth.controller.ts';
import { AuthRepository } from './auth.repository.ts';
import { AuthService } from './auth.service.ts';

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthRepository]
})
export class AuthModule {}
