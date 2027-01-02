import { RetryIcon, SettingsIcon } from '@study/icons';
import type { ErrorKind } from '@study/server/api';
import { Button, ContextMenuItem, RetryButton } from '@study/ui';
import type { ComponentProps, ReactNode } from 'react';

import type { AiReadiness } from '#client/lib/ai-readiness.ts';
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

/** What to say about the provider, or nothing when it played no part in the failure. */
export function aiFailureMessage(kind: ErrorKind | null | undefined) {
  return kind && hasAiFailure(kind) ? aiFailures[kind] : undefined;
}

function hasAiFailure(kind: ErrorKind): kind is keyof typeof aiFailures {
  return Object.hasOwn(aiFailures, kind);
}

/** Repeating the request cannot succeed until the provider or model changes in Settings. */
export function needsAiSettings(kind: ErrorKind | null | undefined): boolean {
  return kind === 'auth' || kind === 'config' || kind === 'model_unavailable';
}

/**
 * Whether a failure shown while AI still isn't set up already leads to Settings, so a readiness
 * notice beside it would only repeat its cause and its button.
 */
export function settingsOffered(
  state: AiReadiness,
  failure: ErrorKind | null | undefined
): boolean {
  return state === 'setup' && needsAiSettings(failure);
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
function AiSettingsButton({
  size,
  variant
}: Pick<ComponentProps<typeof Button>, 'size' | 'variant'>) {
  const { t } = useI18n();

  return (
    <Button size={size} variant={variant} aria-haspopup="dialog" onClick={openAiSettings}>
      {t('AiReadinessOpenSettings')}
    </Button>
  );
}

type FailureRetry = { label: string; onClick: () => void; disabled?: boolean };

/**
 * The way out of a failed model request. Settings leads when only a change there can help and
 * follows the retry when the provider's limit was reached; other failures only offer the retry.
 * `children` are the surface's own further actions, such as dismissing the failed work.
 */
export function AiFailureActions({
  kind,
  retry,
  quiet = false,
  size = 'sm',
  children
}: {
  kind: ErrorKind | null | undefined;
  retry?: FailureRetry & {
    /** Lowers a retry that a surface's own action should lead. */
    variant?: 'outline';
  };
  /** Plain text actions, for a line of details that the failure's own banner already leads. */
  quiet?: boolean;
  size?: ComponentProps<typeof Button>['size'];
  children?: ReactNode;
}) {
  const settings = needsAiSettings(kind);

  return (
    <>
      {settings && <AiSettingsButton size={size} variant={quiet ? 'ghost' : 'default'} />}
      {retry &&
        (quiet ? (
          <Button size={size} variant="ghost" disabled={retry.disabled} onClick={retry.onClick}>
            {retry.label}
          </Button>
        ) : (
          <RetryButton
            size={size}
            {...retry}
            variant={retry.variant ?? (settings ? 'outline' : 'default')}
          />
        ))}
      {kind === 'rate_limited' && (
        <AiSettingsButton size={size} variant={quiet ? 'ghost' : 'outline'} />
      )}
      {children}
    </>
  );
}

/** The same way out as `AiFailureActions`, in the context menu of the failed work. */
export function AiFailureMenuItems({
  kind,
  retry
}: {
  kind: ErrorKind | null | undefined;
  retry: FailureRetry;
}) {
  return (
    <>
      {needsAiSettings(kind) && <AiSettingsMenuItem />}
      <ContextMenuItem disabled={retry.disabled} onClick={retry.onClick}>
        <RetryIcon aria-hidden="true" />
        {retry.label}
      </ContextMenuItem>
      {kind === 'rate_limited' && <AiSettingsMenuItem />}
    </>
  );
}

function AiSettingsMenuItem() {
  const { t } = useI18n();

  return (
    <ContextMenuItem onClick={openAiSettings}>
      <SettingsIcon aria-hidden="true" />
      {t('AiReadinessOpenSettings')}
    </ContextMenuItem>
  );
}

/** The action of a toast that reports a failed model request, when Settings can help. */
export function aiFailureToastAction(
  kind: ErrorKind | null | undefined,
  t: ReturnType<typeof useI18n>['t']
) {
  return aiSettingsHelp(kind)
    ? {
        children: t('AiReadinessOpenSettings'),
        'aria-haspopup': 'dialog' as const,
        onClick: openAiSettings
      }
    : undefined;
}
