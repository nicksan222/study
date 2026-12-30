import type { ProjectId } from '@study/server/api';
import {
  Dialog,
  DialogDismissButton,
  DialogFooter,
  DialogHeading,
  DialogPopup,
  DialogTrigger,
  ErrorState,
  Practice,
  RetryButton,
  Settings
} from '@study/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { AiActionButton as AiButton } from '#client/lib/ai-action-button.tsx';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { ShortsGenerationFields, useShortsGeneration } from '../shorts';
import { focusAfterGeneration, useGenerationDialog } from './generation-dialog';
import { GenerationSources, useGenerationPages } from './generation-sources';
import { maximumSources } from './source-selection-toggle';

/** In the header it stands beside other actions; on the empty page it is the one thing to do. */
const appearances = {
  header: { size: 'sm', variant: 'outline', mark: true },
  page: { size: 'default', variant: 'default', mark: false }
} as const;

type ShortsGenerationActionProps = Readonly<{
  projectId?: ProjectId;
  launcher: keyof typeof appearances;
  onOpenChange?: (open: boolean) => void;
}>;

/** Makes shorts from the notes and materials of a subject, or from a topic alone. */
export function ShortsGenerationAction(props: ShortsGenerationActionProps) {
  return <ShortsGenerationDialog key={String(props.projectId)} {...props} />;
}

function ShortsGenerationDialog({
  projectId,
  launcher,
  onOpenChange
}: ShortsGenerationActionProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const dialog = useGenerationDialog(onOpenChange);

  const showFeed = () => {
    if (projectId === undefined || !dialog.closeAccepted()) return;

    void navigate({ to: '/shorts', search: { project: String(projectId) } });
  };

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.changeOpen}>
      <DialogTrigger
        render={
          <AiButton
            ref={dialog.trigger}
            tier="medium"
            provider="configured-or-chatgpt"
            {...appearances[launcher]}
            label={t('ShortsCreate')}
            disabled={projectId === undefined}
            disabledReason={projectId === undefined ? t('PracticeChooseSubject') : undefined}
          >
            <span>{t('ShortsCreate')}</span>
          </AiButton>
        }
      />
      <DialogPopup
        keepMounted
        finalFocus={() => focusAfterGeneration(dialog.trigger.current)}
        closeLabel={t('Close')}
        variant="practice-generation"
        bottomStickOnMobile={false}
      >
        <DialogHeading title={t('ShortsCreate')} description={t('ShortsCreateHelp')} />
        {dialog.open && projectId !== undefined && (
          <ShortsGenerationPanel key={dialog.instance} projectId={projectId} accepted={showFeed} />
        )}
      </DialogPopup>
    </Dialog>
  );
}

function ShortsGenerationPanel({
  projectId,
  accepted
}: Readonly<{ projectId: ProjectId; accepted: () => void }>) {
  const { t, count } = useI18n();
  const readiness = useAiReadiness('medium');
  const shorts = useShortsGeneration(accepted);
  const { pages, inputs, setInputs } = useGenerationPages(projectId);
  const [capturePending, setCapturePending] = useState(false);
  const tooMany = inputs.length > maximumSources;
  const canStart = readiness === 'ready' && shorts.ready && !capturePending && !tooMany;
  const start = () => shorts.start(projectId, inputs);

  return (
    <>
      <Practice.GenerationLayout>
        <Practice.GenerationBrief>
          <Practice.GenerationSettings>
            <ShortsGenerationFields shorts={shorts} disabled={shorts.isPending} />
          </Practice.GenerationSettings>
        </Practice.GenerationBrief>
        <Practice.GenerationPages>
          <GenerationSources
            project={projectId}
            pages={pages}
            inputs={inputs}
            onChange={setInputs}
            disabled={shorts.isPending}
            onCapturePending={setCapturePending}
          />
        </Practice.GenerationPages>
      </Practice.GenerationLayout>
      <Practice.GenerationStatus>
        <AiReadinessNotice state={readiness} />
        {tooMany && (
          <Settings.Feedback role="status">{t('PracticeGenerateLimit')}</Settings.Feedback>
        )}
        <DeviceNotice unavailable={shorts.unavailable} silent={shorts.silent} />
        {shorts.isError && (
          <ErrorState
            layout="inline"
            title={t('ShortsStartError')}
            action={
              <RetryButton
                variant="outline"
                size="sm"
                disabled={!canStart}
                onClick={start}
                label={t('Retry')}
              />
            }
          />
        )}
      </Practice.GenerationStatus>
      <DialogFooter>
        {inputs.length > 0 && (
          <Practice.FooterNote>
            {t('PracticeGenerateBackground', { sources: count('source', inputs.length) })}
          </Practice.FooterNote>
        )}
        <DialogDismissButton label={t('Close')} />
        <AiButton
          tier="medium"
          label={t('PracticeGenerateStart')}
          workingLabel={t('QuizGenerating')}
          pending={shorts.isPending}
          disabled={!canStart}
          onClick={start}
        >
          {t('PracticeGenerateStart')}
        </AiButton>
      </DialogFooter>
    </>
  );
}

/** What this device cannot do for a short: make its video at all, or give it a voice. */
function DeviceNotice({
  unavailable,
  silent
}: Readonly<{ unavailable: boolean; silent: boolean }>) {
  const { t } = useI18n();

  if (!unavailable && !silent) return null;

  return (
    <Settings.Feedback role="status">
      {t(unavailable ? 'ShortsUnavailableBody' : 'ShortsSilent')}
    </Settings.Feedback>
  );
}
