import { InfoIcon } from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import type { ConfigurationWaitReason, ErrorKind, QuizAttemptCompleted } from '@study/server/api';
import { Notice } from '@study/ui';

import { aiFailures, aiSettingsHelp } from '#client/lib/ai-failure.tsx';
import { AiSettingsNotice } from '#client/lib/ai-readiness-notice.tsx';
import { ConfigurationWait } from '#client/lib/configuration-wait.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

type Result = QuizAttemptCompleted['questions'][number];

interface GradingBlock {
  waitReason?: ConfigurationWaitReason;
  failureKind?: ErrorKind;
  notGraded: ReadonlySet<bigint>;
}

/** What keeps written answers from being graded, or nothing while every grade can still arrive. */
export function gradingBlock(results: readonly Result[]): GradingBlock | undefined {
  const notGraded = new Set<bigint>();
  let waitReason: ConfigurationWaitReason | undefined;
  let failureKind: ErrorKind | undefined;

  for (const result of results) {
    if (result.kind !== 'open' && result.kind !== 'fill_blank') continue;

    waitReason ??= result.configurationWaitReason;

    if (result.failureKind) {
      failureKind ??= result.failureKind;
      notGraded.add(result.id);
    }
  }

  return waitReason || failureKind ? { waitReason, failureKind, notGraded } : undefined;
}

/** Says why grading is paused, or that it stopped. A pause comes first: it ends from Settings. */
export function GradingNotice({ block }: { block: GradingBlock }) {
  if (block.waitReason) return <ConfigurationWait reason={block.waitReason} />;

  return <GradingFailure kind={block.failureKind} />;
}

/** Grading never resumes by itself, so a cause here must not ask to try again. */
const gradingFailures: Partial<Record<ErrorKind, StaticMessageKey>> = {
  ...aiFailures,
  rate_limited: 'PracticeGradingRateLimited',
  transient: 'PracticeGradingTransient'
};

function GradingFailure({ kind }: { kind: ErrorKind | undefined }) {
  const { t } = useI18n();
  const cause = kind && gradingFailures[kind];
  const text = [t('PracticeGradingFailed'), cause && t(cause), t('PracticeGradingRetake')]
    .filter(Boolean)
    .join(' ');

  return aiSettingsHelp(kind) ? (
    <AiSettingsNotice tone="warning" icon={<InfoIcon />}>
      {text}
    </AiSettingsNotice>
  ) : (
    <Notice tone="warning" icon={<InfoIcon />}>
      {text}
    </Notice>
  );
}
