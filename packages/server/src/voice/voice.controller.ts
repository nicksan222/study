import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation, ContractInput } from '#core/rpc/contract.decorator';
import { Input, Signal } from '#core/rpc/input.decorator';

import type { CancelInstallInput } from './dto/cancel-install.dto.ts';
import type { DictationInput } from './dto/transcribe.dto.ts';
import { VoiceService } from './voice.service.ts';

@Contract('voice')
export class VoiceController implements ContractImplementation<'voice'> {
  constructor(private readonly voice: VoiceService) {}

  status() {
    return this.voice.status();
  }

  install(@Input() _input: ContractInput<'voice', 'install'>, @Signal() signal?: AbortSignal) {
    return this.voice.install(signal);
  }

  cancelInstall(@Input() { installationId }: CancelInstallInput) {
    return this.voice.cancelInstall(installationId);
  }

  remove() {
    return this.voice.remove();
  }

  transcribe(@Input() input: DictationInput, @Signal() signal?: AbortSignal) {
    return this.voice.transcribe(input, signal);
  }
}
