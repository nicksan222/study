import { Module } from '@nestjs/common';

import { RpcModule } from '#core/rpc';

import { CodeService } from './code.service.ts';
import { StudyFunctions } from './study-functions.service.ts';

/** Runs code written by agents against Study's contract, except what the code policy closes. */
@Module({
  imports: [RpcModule],
  providers: [CodeService, StudyFunctions],
  exports: [CodeService, StudyFunctions]
})
export class CodeModule {}
