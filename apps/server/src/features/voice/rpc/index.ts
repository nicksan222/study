/** @file Typed speech transport delegates lifecycle and inference to the feature service. */
import { VoiceRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Voice } from '#server/features/voice/service/index';

export const VoiceRpcLive = defineRpc(VoiceRpc, { voice: Voice }, ({ voice }) => ({
  'voice.cancelInstall': ({ installationId }) => voice.cancelInstall(installationId)
}));
