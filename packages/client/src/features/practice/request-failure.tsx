import type { ErrorKind } from '@study/server/api';
import { Button, ErrorState } from '@study/ui';

import {
  AiFailureActions,
  aiFailures,
  aiSettingsHelp,
  needsAiSettings
} from '#client/lib/ai-failure.tsx';
import type { AiReadiness } from '#client/lib/ai-readiness.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useSetupCompleted } from '#client/lib/use-setup-completed.ts';

const failureCauses = {
  ...aiFailures,
  not_found: 'PracticeGenerationFailureNotFound',
  unsupported: 'PracticeGenerationFailureUnsupported'
} as const satisfies Partial<Record<ErrorKind, string>>;

export type FailureCause = (typeof failureCauses)[keyof typeof failureCauses];

/** The known cause of a failed request to a model; other kinds have nothing useful to add. */
export function modelFailureCause(kind: ErrorKind): FailureCause | undefined {
  return Object.hasOwn(failureCauses, kind)
    ? failureCauses[kind as keyof typeof failureCauses]
    : undefined;
}

/** Accepting queued work calls no model, so a transport failure says nothing about the provider. */
export function queuedFailureCause(kind: ErrorKind): FailureCause | undefined {
  return kind === 'transient' ? undefined : modelFailureCause(kind);
}

type Recovery = {
  kind?: ErrorKind;
  retry?: { onClick: () => void; disabled?: boolean };
  alternative?: { label: string; onClick: () => void };
};

/**
 * A practice request that failed: what could not be done, why, and the ways out. While the
 * readiness notice already asks for the same Settings, it speaks alone. Once that setup is
 * completed the cause is outdated, and only the retry is left. A form whose own button repeats the
 * request passes no `retry`.
 */
export function RequestFailure({
  title,
  cause,
  kind,
  readiness,
  retry,
  alternative
}: Recovery & {
  title: string;
  cause?: FailureCause | 'PracticeStudyNotesEvidenceLimit';
  readiness: AiReadiness;
}) {
  const { t } = useI18n();
  const outdated = useSetupCompleted(readiness, needsAiSettings(kind));
  const current = outdated ? undefined : kind;
  const recoverable = retry || alternative || aiSettingsHelp(current);

  if (readiness === 'setup' && needsAiSettings(kind)) return null;

  return (
    <ErrorState
      layout="inline"
      title={title}
      description={cause && !outdated ? t(cause) : undefined}
      action={
        recoverable && <RecoveryActions kind={current} retry={retry} alternative={alternative} />
      }
    />
  );
}

function RecoveryActions({ kind, retry, alternative }: Recovery) {
  const { t } = useI18n();

  return (
    <AiFailureActions kind={kind} retry={retry && { ...retry, label: t('Retry') }}>
      {alternative && (
        <Button size="sm" variant="outline" onClick={alternative.onClick}>
          {alternative.label}
        </Button>
      )}
    </AiFailureActions>
  );
}
