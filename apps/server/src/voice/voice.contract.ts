import { z } from 'zod';

import { allDependencies, mutation, query } from '../api/protocol.ts';
import { cancelInstallInputSchema } from './dto/cancel-install.dto.ts';
import { dictationInputSchema } from './dto/transcribe.dto.ts';
import { transcriptionSchema } from './entities/transcription.entity.ts';
import { voiceStatusSchema } from './entities/voice-status.entity.ts';

const external = { changes: 'external' } as const;

const none = z.object({});

export const voiceContract = {
  status: query(none, voiceStatusSchema, { dependencies: allDependencies, refresh: 'external' }),
  install: mutation(none, none, external),
  cancelInstall: mutation(cancelInstallInputSchema, none, external),
  remove: mutation(none, none, external),
  transcribe: mutation(dictationInputSchema, transcriptionSchema, external)
};
