import type { CancelInstallInput, DictationInput } from '@study/contracts';

import { Contract } from '../core/rpc/contract.decorator.ts';
import type {
  CallOptions,
  ContractImplementation,
  ContractInput
} from '../core/rpc/contract.decorator.ts';
import { VoiceService } from './voice.service.ts';

@Contract('voice')
export class VoiceController implements ContractImplementation<'voice'> {
  constructor(private readonly voice: VoiceService) {}

  status() {
    return this.voice.status();
  }

  install(_input: ContractInput<'voice', 'install'>, { signal }: CallOptions) {
    return this.voice.install(signal);
  }

  cancelInstall({ installationId }: CancelInstallInput) {
    return this.voice.cancelInstall(installationId);
  }

  remove() {
    return this.voice.remove();
  }

  transcribe(input: DictationInput, { signal }: CallOptions) {
    return this.voice.transcribe(input, signal);
  }
}
