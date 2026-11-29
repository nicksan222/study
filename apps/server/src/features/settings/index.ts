/** @file Exposes the public Settings service and preference reads. */

export { Settings } from './service/index.ts';
export {
  language,
  readLanguage,
  readWorkspacePreferences,
  workspacePreferences
} from './service/preferences.ts';
