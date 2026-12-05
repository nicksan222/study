import { Contract } from '#core/rpc/contract.decorator';
import type {
  CallOptions,
  ContractImplementation,
  ContractInput
} from '#core/rpc/contract.decorator';

import type { CancelInstallInput } from './dto/cancel-install.dto.ts';
import type { DictationInput } from './dto/transcribe.dto.ts';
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
