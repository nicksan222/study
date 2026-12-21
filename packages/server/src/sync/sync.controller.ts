import { Contract, Input, Signal } from '#core/rpc';
import type { ContractImplementation } from '#core/rpc';

import type {
  BeginConnectInput,
  CancelConnectInput,
  CompleteConnectInput,
  SyncNowInput,
  SyncProviderInput
} from './dto/sync.dto.ts';
import { SyncService } from './sync.service.ts';

@Contract('sync')
export class SyncController implements ContractImplementation<'sync'> {
  constructor(private readonly sync: SyncService) {}

  status() {
    return this.sync.status();
  }

  beginConnect(@Input() input: BeginConnectInput) {
    return this.sync.beginConnect(input);
  }

  completeConnect(@Input() input: CompleteConnectInput, @Signal() signal?: AbortSignal) {
    return this.sync.completeConnect(input, signal);
  }

  cancelConnect(@Input() input: CancelConnectInput) {
    return this.sync.cancelConnect(input);
  }

  disconnect(@Input() input: SyncProviderInput) {
    return this.sync.disconnect(input);
  }

  syncNow(@Input() input: SyncNowInput, @Signal() signal?: AbortSignal) {
    return this.sync.syncNow(input, signal);
  }
}
