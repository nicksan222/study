import { AiModelSettingsView, AiAccountSettingsView } from './ai.view';
import { useAiSettings, useModelSettings } from './use-ai-settings';

export function AiModelSettings({ onConnect }: { onConnect?: () => void }) {
  return <AiModelSettingsView model={useModelSettings()} onConnect={onConnect} />;
}

/** Shares the complete sign-in lifecycle without exposing model tuning during first run. */
export function AiAccountSettings({ showHeading = true }: { showHeading?: boolean }) {
  return <AiAccountSettingsView model={useAiSettings()} showHeading={showHeading} />;
}
