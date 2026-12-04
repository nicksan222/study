import { Injectable } from '@nestjs/common';
import type {
  DictationInput,
  Transcription,
  VoiceInstallationId,
  VoiceStatus
} from '@study/contracts';

@Injectable()
export class VoiceService {
  status(): Promise<VoiceStatus> {
    throw new Error('Not implemented');
  }

  install(): Promise<Record<string, never>> {
    throw new Error('Not implemented');
  }

  cancelInstall(installationId: VoiceInstallationId): Promise<Record<string, never>> {
    throw new Error('Not implemented');
  }

  remove(): Promise<Record<string, never>> {
    throw new Error('Not implemented');
  }

  transcribe(input: DictationInput): Promise<Transcription> {
    throw new Error('Not implemented');
  }
}
