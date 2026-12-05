import type { VoiceInstallationId } from '@study/contracts';

export type Operation = 'installing' | 'removing' | 'transcribing';

export interface Installation {
  readonly id: VoiceInstallationId;
  readonly controller: AbortController;
  readonly finished: Promise<void>;
}
