import { Contract } from '#core/rpc/contract.decorator';
import type {
  CallOptions,
  ContractImplementation,
  ContractInput
} from '#core/rpc/contract.decorator';

import type {
  AcceptRestoreInput,
  BackupInput,
  ImportBackupInput
} from './dto/backup-inputs.dto.ts';
import type { SearchInput } from './dto/search.dto.ts';
import { SystemService } from './system.service.ts';

@Contract('system')
export class SystemController implements ContractImplementation<'system'> {
  constructor(private readonly system: SystemService) {}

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

  exportLibrary() {
    return this.system.exportLibrary();
  }

  importLibrary(bytes: Uint8Array) {
    return this.system.importLibrary(bytes);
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

  changes(_input: ContractInput<'system', 'changes'>, { signal }: CallOptions) {
    return this.system.changes(signal);
  }
}
