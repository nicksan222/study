import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

import type { ConnectSyncInput } from './dto/connect-sync.dto.ts';
import { SyncService } from './sync.service.ts';

@Contract('sync')
export class SyncController implements ContractImplementation<'sync'> {
  constructor(private readonly sync: SyncService) {}

  status() {
    return this.sync.status();
  }

  connect(@Input() input: ConnectSyncInput) {
    return this.sync.connect(input);
  }

  disconnect() {
    return this.sync.disconnect();
  }
}
