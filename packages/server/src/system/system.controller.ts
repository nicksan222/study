import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation, ContractInput } from '#core/rpc/contract.decorator';
import { Input, Signal } from '#core/rpc/input.decorator';

import type {
  AcceptRestoreInput,
  BackupInput,
  ImportBackupInput
} from './dto/backup-inputs.dto.ts';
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

  readBackup(@Input() { id }: BackupInput) {
    return this.system.readBackup(id);
  }

  importBackup(@Input() { bytes }: ImportBackupInput) {
    return this.system.importBackup(bytes);
  }

  deleteBackup(@Input() { id }: BackupInput) {
    return this.system.deleteBackup(id);
  }

  previewRestore(@Input() { id }: BackupInput) {
    return this.system.previewRestore(id);
  }

  acceptRestore(@Input() input: AcceptRestoreInput) {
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

  startWorkers() {
    return this.system.startWorkers();
  }

  stopWorkers() {
    return this.system.stopWorkers();
  }

  changes(@Input() _input: ContractInput<'system', 'changes'>, @Signal() signal?: AbortSignal) {
    return this.system.changes(signal);
  }
}
