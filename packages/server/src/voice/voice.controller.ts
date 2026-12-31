import { Contract, Input, Signal } from '#core/rpc';
import type { ContractImplementation, ContractInput } from '#core/rpc';

import type { CancelInstallInput } from './dto/cancel-install.dto.ts';
import type { DictationInput } from './dto/transcribe.dto.ts';
import { NarrationService } from './narration.service.ts';
import { VoiceService } from './voice.service.ts';

@Contract('voice')
export class VoiceController implements ContractImplementation<'voice'> {
  constructor(
    private readonly voice: VoiceService,
    private readonly narration: NarrationService
  ) {}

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

  narratorStatus() {
    return this.narration.status();
  }

  installNarrator(
    @Input() _input: ContractInput<'voice', 'installNarrator'>,
    @Signal() signal?: AbortSignal
  ) {
    return this.narration.install(signal);
  }

  cancelNarratorInstall(@Input() { installationId }: CancelInstallInput) {
    return this.narration.cancelInstall(installationId);
  }

  removeNarrator() {
    return this.narration.remove();
  }
}
