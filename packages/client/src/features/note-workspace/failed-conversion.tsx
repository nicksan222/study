import { CancelIcon, RetryIcon } from '@study/icons';
import type { ChatMessage, MessageVersion } from '@study/server/api';
import {
  RetryButton,
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
  ErrorState
} from '@study/ui';

import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { useFailedConversion } from './failed-conversion.queries';
import { NoteError, NoteReadError } from './status';

/** Keeps failed work visible and recoverable without hiding the original note. */
export function FailedMessageConversion({
  message,
  version
}: {
  message: ChatMessage;
  version: MessageVersion;
}) {
  const { t } = useI18n();
  const { snapshot, mutation, canRetry, readiness } = useFailedConversion(message, version);

  return (
    <>
      <AiReadinessNotice state={readiness} />
      <ContextMenu>
        <ContextMenuTrigger render={<div />} onContextMenu={deferContextMenu}>
          <ErrorState
            title={t('NoteConversionFailed')}
            description={t('NoteConversionFailedHelp')}
            action={
              <>
                <RetryButton
                  size="sm"
                  variant="outline"
                  disabled={!canRetry || mutation.isPending}
                  onClick={() => mutation.mutate('retry')}
                  label={t('Retry')}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate('discard')}
                >
                  {t('NoteDiscardConversion')}
                </Button>
              </>
            }
          />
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
