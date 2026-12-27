import { AiAccountSettingsView, AiSettingsView } from './ai.view';
import { useAiSettings, useModelSettings } from './use-ai-settings';

export function AiSettings() {
  return <AiSettingsView model={useModelSettings()} />;
}

/** Shares the complete sign-in lifecycle without exposing model tuning during first run. */
export function AiAccountSettings() {
  return <AiAccountSettingsView model={useAiSettings()} />;
}
