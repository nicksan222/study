import { AiAccountSettingsView, AiSettingsView } from './ai.view';
import { useModelSettings } from './use-ai-settings';

export function AiSettings() {
  return <AiSettingsView model={useModelSettings()} />;
}

/** Shares the complete sign-in lifecycle, with model choice only where a key needs it. */
export function AiAccountSettings() {
  return <AiAccountSettingsView model={useModelSettings()} />;
}
