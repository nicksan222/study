import { CancelIcon, RetryIcon } from '@study/icons';
import type { ChatMessage, MessageVersion } from '@study/server/api';
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@study/ui';

import { needsAiSettings } from '#client/lib/ai-failure.tsx';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { useFailedConversion } from './failed-conversion.queries';
import { NoteError, NoteReadError, WorkFailure } from './status';

/** Keeps failed work visible and recoverable without hiding the original note. */
export function FailedMessageConversion({
  message,
  version
}: {
  message: ChatMessage;
  version: MessageVersion;
}) {
  const { t } = useI18n();
  const { snapshot, mutation, canRetry, readiness, failureKind } = useFailedConversion(
    message,
    version
  );

  return (
    <>
      {!(readiness === 'setup' && needsAiSettings(failureKind)) && (
        <AiReadinessNotice tier="tiny" state={readiness} />
      )}
      <ContextMenu>
        <ContextMenuTrigger render={<div />} onContextMenu={deferContextMenu}>
          <WorkFailure
            work="convert"
            kind={failureKind}
            help={t('NoteConversionFailedHelp')}
            retry={{
              label: t('Retry'),
              disabled: !canRetry || mutation.isPending,
              onClick: () => mutation.mutate('retry')
            }}
          >
            <Button
              size="sm"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate('discard')}
            >
              {t('NoteDiscardConversion')}
            </Button>
          </WorkFailure>
        </ContextMenuTrigger>
        <ContextMenuPopup>
          <ContextMenuItem
            disabled={!canRetry || mutation.isPending}
            onClick={() => mutation.mutate('retry')}
          >
            <RetryIcon aria-hidden="true" />
            {t('Retry')}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            variant="destructive"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate('discard')}
          >
            <CancelIcon aria-hidden="true" />
            {t('NoteDiscardConversion')}
          </ContextMenuItem>
        </ContextMenuPopup>
      </ContextMenu>
      {snapshot.error && (
        <NoteReadError error={snapshot.error} retry={() => void snapshot.refetch()} />
      )}
      {mutation.error && (
        <NoteError
          error={mutation.error}
          retry={
            mutation.variables === 'discard' || readiness === 'ready'
              ? () => {
                  if (
                    mutation.variables &&
                    (mutation.variables === 'discard' || readiness === 'ready')
                  )
                    mutation.mutate(mutation.variables);
                }
              : undefined
          }
        />
      )}
    </>
  );
}
