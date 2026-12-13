import { z } from 'zod';

import { allDependencies, mutation, query } from '../api/protocol.ts';
import { usageQuerySchema } from './dto/query-usage.dto.ts';
import { appearancePreferencesPatchSchema } from './dto/save-appearance-preferences.dto.ts';
import { saveModelTierSchema } from './dto/save-model-tier.dto.ts';
import {
  connectTursoSchema,
  saveStorageSettingsSchema,
  uploadToTursoSchema
} from './dto/save-storage-settings.dto.ts';
import { voiceSettingsPatchSchema } from './dto/save-voice-settings.dto.ts';
import { agentRulesSchema } from './entities/agent-rules.entity.ts';
import { appSettingsSchema } from './entities/app-settings.entity.ts';
import { appearancePreferencesSchema } from './entities/appearance-preferences.entity.ts';
import { concurrencySettingsSchema } from './entities/concurrency-settings.entity.ts';
import { llmSettingsSchema } from './entities/llm-settings.entity.ts';
import {
  modelCatalogRefreshSchema,
  modelCatalogViewSchema,
  modelUpdateSchema
} from './entities/model-update.entity.ts';
import { quizSettingsSchema } from './entities/quiz-settings.entity.ts';
import { reviewSettingsSchema } from './entities/review-settings.entity.ts';
import {
  storageSettingsSchema,
  tursoConnectionSchema,
  tursoSyncSchema,
  tursoUploadSchema
} from './entities/storage-settings.entity.ts';
import { usageReportSchema } from './entities/usage-report.entity.ts';
import { voiceSettingsSchema } from './entities/voice-settings.entity.ts';
import { workspacePreferencesSchema } from './entities/workspace-preferences.entity.ts';

const empty = z.object({});

const saved = z.object({});

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const modelReads = { dependencies: ['settings', 'auth'], refresh: 'database' } as const;

const writes = { changes: ['settings'] } as const;

export const settingsContract = {
  voiceSettings: query(empty, voiceSettingsSchema, reads),
  saveVoiceSettings: mutation(voiceSettingsPatchSchema, saved, writes),
  saveModelTier: mutation(saveModelTierSchema, saved, writes),
  modelUpdates: query(empty, z.array(modelUpdateSchema), modelReads),
  modelCatalog: query(empty, modelCatalogViewSchema, modelReads),
  refreshModelCatalog: mutation(empty, modelCatalogRefreshSchema, writes),
  applyModelUpdate: mutation(modelUpdateSchema, saved, writes),
  dismissModelUpdate: mutation(modelUpdateSchema, saved, writes),
  usage: query(usageQuerySchema, usageReportSchema, reads),
  agentRules: query(empty, agentRulesSchema, reads),
  saveAgentRules: mutation(agentRulesSchema, saved, writes),
  quizSettings: query(empty, quizSettingsSchema, reads),
  saveQuizSettings: mutation(quizSettingsSchema, saved, writes),
  workspacePreferences: query(empty, workspacePreferencesSchema, reads),
  saveWorkspacePreferences: mutation(workspacePreferencesSchema, saved, writes),
  concurrencySettings: query(empty, concurrencySettingsSchema, reads),
  saveConcurrencySettings: mutation(concurrencySettingsSchema, saved, writes),
  appearancePreferences: query(empty, appearancePreferencesSchema, reads),
  saveAppearancePreferences: mutation(appearancePreferencesPatchSchema, saved, writes),
  appSettings: query(empty, appSettingsSchema, reads),
  llmSettings: query(empty, llmSettingsSchema, reads),
  reviewSettings: query(empty, reviewSettingsSchema, reads),
  saveAppSettings: mutation(appSettingsSchema, saved, writes),
  saveLlmSettings: mutation(llmSettingsSchema, saved, writes),
  saveReviewSettings: mutation(reviewSettingsSchema, saved, writes),
  storageSettings: query(empty, storageSettingsSchema, reads),
  saveStorageSettings: mutation(saveStorageSettingsSchema, saved, writes),
  connectTurso: mutation(connectTursoSchema, tursoConnectionSchema, writes),
  uploadToTurso: mutation(uploadToTursoSchema, tursoUploadSchema, writes),
  tursoSync: query(empty, tursoSyncSchema, reads),
  /** Stages the uploaded library for the next start; the caller reloads to run on it. */
  downloadFromTurso: mutation(empty, z.void(), { changes: 'external' })
};
