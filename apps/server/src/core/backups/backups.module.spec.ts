import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { backupScopeSchema } from '../../system/entities/backup.entity.ts';
import { BackupParticipant } from './backup-participant.decorator.ts';
import { BackupsModule } from './backups.module.ts';

class ScopeHooks {
  backupScope() {
    return backupScopeSchema.parse(
      Object.fromEntries(Object.keys(backupScopeSchema.shape).map((field) => [field, 0]))
    );
  }

  backupRestoreBlocked(): boolean {
    return false;
  }
}

@BackupParticipant()
@Injectable()
class ScopeOwner extends ScopeHooks {}

@BackupParticipant()
@Injectable()
class SecondScopeOwner extends ScopeHooks {}

@Injectable()
class UndecoratedProvider extends ScopeHooks {}

@Module({ providers: [ScopeOwner, UndecoratedProvider] })
class OneOwnerModule {}

@Module({ providers: [SecondScopeOwner] })
class SecondOwnerModule {}

test('discovers participants across modules and rejects multiple declared scope owners', async () => {
  const owner = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(), BackupsModule, OneOwnerModule]
  }).compile();

  onTestFinished(() => owner.close());
  await expect(owner.init()).resolves.toBe(owner);
  const duplicate = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(), BackupsModule, OneOwnerModule, SecondOwnerModule]
  }).compile();

  onTestFinished(() => duplicate.close());
  await expect(duplicate.init()).rejects.toMatchObject({
    kind: 'internal',
    message: 'More than one backup scope owner'
  });
});
