import { z } from 'zod';

import { storageModeSchema } from '../entities/storage-settings.entity.ts';

export const saveStorageSettingsSchema = z.object({ mode: storageModeSchema });

export type SaveStorageSettings = z.infer<typeof saveStorageSettingsSchema>;
