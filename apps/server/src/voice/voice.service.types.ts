import type { VoiceInstallationId } from './entities/voice-status.entity.ts';

export type Operation = 'installing' | 'removing' | 'transcribing';

export interface Installation {
  readonly id: VoiceInstallationId;
  readonly controller: AbortController;
  readonly finished: Promise<void>;
}
