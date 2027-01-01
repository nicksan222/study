import type { ErrorKind } from '@study/server/api';
import { Button, RetryButton } from '@study/ui';
import type { ComponentProps, ReactNode } from 'react';

import { openAiSettings } from '#client/lib/ai-settings-dialog.ts';
import { toStudyError } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** What a failed model request says about the AI provider, whichever feature made it. */
export const aiFailures = {
  auth: 'AiFailureAuth',
  config: 'AiFailureConfig',
  model_unavailable: 'AiFailureModelUnavailable',
  rate_limited: 'AiFailureRateLimited',
  transient: 'AiFailureTransient'
} as const satisfies Partial<Record<ErrorKind, string>>;

/** Repeating the request cannot succeed until the provider or model changes in Settings. */
export function needsAiSettings(kind: ErrorKind | null | undefined): boolean {
  return kind === 'auth' || kind === 'config' || kind === 'model_unavailable';
}

type ProviderRefusal = Exclude<keyof typeof aiFailures, 'transient'>;

/** Switching provider also gets past a limit that would otherwise lift by itself. */
export function aiSettingsHelp(kind: ErrorKind | null | undefined): kind is ProviderRefusal {
  return needsAiSettings(kind) || kind === 'rate_limited';
}

/**
 * The AI provider's part in a refused request to the server. A request the server never
 * answered says nothing about the provider, so its `transient` kind is left out.
 */
export function providerRefusal(error: Error | null): ProviderRefusal | undefined {
  const kind = error && toStudyError(error).kind;

  return aiSettingsHelp(kind) ? kind : undefined;
}

/** Opens the AI models settings over the current page. */
export function AiSettingsButton({
  size = 'sm',
  variant = 'outline'
}: Pick<ComponentProps<typeof Button>, 'size' | 'variant'>) {
  const { t } = useI18n();

  return (
    <Button size={size} variant={variant} aria-haspopup="dialog" onClick={openAiSettings}>
      {t('AiReadinessOpenSettings')}
    </Button>
  );
}

/**
 * The way out of a failed model request. Settings leads when only a change there can help and
 * follows the retry when the provider's limit was reached; other failures only offer the retry.
 * `children` are the surface's own further actions, such as dismissing the failed work.
 */
export function AiFailureActions({
  kind,
  retry,
  size = 'sm',
  children
}: {
  kind: ErrorKind | null | undefined;
  retry?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    /** Lowers a retry that a surface's own action should lead. */
    variant?: 'outline';
  };
  size?: ComponentProps<typeof Button>['size'];
  children?: ReactNode;
}) {
  const settings = needsAiSettings(kind);

  return (
    <>
      {settings && <AiSettingsButton size={size} variant="default" />}
      {retry && (
        <RetryButton
          size={size}
          {...retry}
          variant={retry.variant ?? (settings ? 'outline' : 'default')}
        />
      )}
      {kind === 'rate_limited' && <AiSettingsButton size={size} />}
      {children}
    </>
  );
}
