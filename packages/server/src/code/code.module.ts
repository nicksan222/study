import { Module } from '@nestjs/common';

import { RpcModule } from '#core/rpc';

import { CodeService } from './code.service.ts';
import { StudyFunctions } from './study-functions.service.ts';

/** Runs code written by agents against the parts of Study's contract the code policy opens. */
@Module({
  imports: [RpcModule],
  providers: [CodeService, StudyFunctions],
  exports: [CodeService, StudyFunctions]
})
export class CodeModule {}
