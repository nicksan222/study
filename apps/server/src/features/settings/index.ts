/** @file Exposes the public Settings service and preference reads. */

export { Settings } from './service/index.ts';
export { language, readLanguage } from './service/language.ts';
export { readWorkspacePreferences, workspacePreferences } from './service/workspace-preferences.ts';
