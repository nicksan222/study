import { z } from 'zod';

import { allDependencies, mutation, query } from '#api/protocol';

import { cancelInstallInputSchema } from './dto/cancel-install.dto.ts';
import { dictationInputSchema } from './dto/transcribe.dto.ts';
import { transcriptionSchema } from './entities/transcription.entity.ts';
import {
  modelInstallationStatusSchema,
  voiceStatusSchema
} from './entities/voice-status.entity.ts';

const external = { changes: 'external' } as const;

const none = z.object({});

const live = { dependencies: allDependencies, refresh: 'external' } as const;

export const voiceContract = {
  status: query(none, voiceStatusSchema, live),
  install: mutation(none, none, external),
  cancelInstall: mutation(cancelInstallInputSchema, none, external),
  remove: mutation(none, none, external),
  transcribe: mutation(dictationInputSchema, transcriptionSchema, external),
  narratorStatus: query(none, modelInstallationStatusSchema, live),
  installNarrator: mutation(none, none, external),
  cancelNarratorInstall: mutation(cancelInstallInputSchema, none, external),
  removeNarrator: mutation(none, none, external)
};
