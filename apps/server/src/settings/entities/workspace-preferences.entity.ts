import { z } from 'zod';

import { exportFormatSchema } from '../../api/exports.ts';
import { conversionStrategyIdSchema } from '../../sources/entities/conversion-strategy.entity.ts';

export const workspacePreferencesSchema = z.object({
  autosaveIntervalSeconds: z.int().min(1).max(30),
  spellcheck: z.boolean(),
  defaultExportFormat: exportFormatSchema,
  defaultAiDetail: z.enum(['brief', 'balanced', 'detailed']),
  autoTitleNotes: z.boolean(),
  autoAnswerQuestions: z.boolean(),
  textConversionMode: z.enum(['manual', 'automatic']),
  textConversionStrategy: conversionStrategyIdSchema,
  sidebarDensity: z.enum(['comfortable', 'compact']),
  sidebarCompactNavigation: z.boolean(),
  sidebarTimeFormat: z.enum(['relative', 'absolute']),
  editorFontSize: z.int().min(14).max(24),
  readerFontSize: z.int().min(14).max(24),
  expandPages: z.boolean()
});

export type WorkspacePreferences = z.infer<typeof workspacePreferencesSchema>;

export const defaultWorkspacePreferences: WorkspacePreferences = {
  autosaveIntervalSeconds: 3,
  spellcheck: true,
  defaultExportFormat: 'markdown',
  defaultAiDetail: 'balanced',
  autoTitleNotes: false,
  autoAnswerQuestions: false,
  textConversionMode: 'manual',
  textConversionStrategy: 'chatgpt',
  sidebarDensity: 'comfortable',
  sidebarCompactNavigation: false,
  sidebarTimeFormat: 'relative',
  editorFontSize: 16,
  readerFontSize: 16,
  expandPages: false
};
