import type {
  AcceptRestoreInput,
  BackupInput,
  ImportBackupInput,
  SearchInput
} from '@study/contracts';

import { ChangeStreamService } from '../core/live/change-stream.service.ts';
import { Contract } from '../core/rpc/contract.decorator.ts';
import type { CallOptions, ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { SystemService } from './system.service.ts';

@Contract('system')
export class SystemController implements ContractImplementation<'system'> {
  constructor(
    private readonly system: SystemService,
    private readonly changeStream: ChangeStreamService
  ) {}

  createBackup() {
    return this.system.createBackup();
  }

  listBackups() {
    return this.system.listBackups();
  }

  readBackup({ id }: BackupInput) {
    return this.system.readBackup(id);
  }

  importBackup({ bytes }: ImportBackupInput) {
    return this.system.importBackup(bytes);
  }

  deleteBackup({ id }: BackupInput) {
    return this.system.deleteBackup(id);
  }

  previewRestore({ id }: BackupInput) {
    return this.system.previewRestore(id);
  }

  acceptRestore(input: AcceptRestoreInput) {
    return this.system.acceptRestore(input);
  }

  restoreStatus() {
    return this.system.restoreStatus();
  }

  discardRestoreRecovery() {
    return this.system.discardRestoreRecovery();
  }

  health() {
    return this.system.health();
  }

  search(input: SearchInput) {
    return this.system.search(input);
  }

  startWorkers() {
    return this.system.startWorkers();
  }

  stopWorkers() {
    return this.system.stopWorkers();
  }

  changes(_input: object, { signal }: CallOptions) {
    return this.changeStream.open(signal);
  }
}
