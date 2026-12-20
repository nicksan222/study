import {
  PageIcon,
  PrivateContextIcon,
  ReplyIcon,
  ContextSettingsIcon,
  AssistantMessageIcon,
  MessageAuthorIcon
} from '@study/icons';
import { selectionReferenceKey } from '@study/server/api';
import type { RunSelectionContext } from '@study/server/api';
import {
  ContextMenu,
  ContextMenuPopup,
  ContextMenuTrigger,
  Loading,
  Notebook,
  RichNoteContent
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { CapturedInputLink } from '../source-library';
import { CopySubmenu } from './copy-submenu';
import { NoteReadError } from './status';

export function CapturedContext({ requestId }: { requestId: string }) {
  const { t } = useI18n();
  const state = useQuery(
    orpc.notes.inspectNoteContext.queryOptions({ input: { requestId: requestId } })
  );
  const context = state.isError ? undefined : state.data;

  return (
    <Notebook.Captured>
      {state.isPending && <Loading label={t('LoadingStudy')} />}
      {state.error && <NoteReadError error={state.error} retry={() => void state.refetch()} />}
      {context && <ContextSnapshot context={context} />}
    </Notebook.Captured>
  );
}

function ContextSnapshot({ context }: { context: RunSelectionContext }) {
  const { t } = useI18n();

  return (
    <>
      <Notebook.ContextNotice>
        <PrivateContextIcon aria-hidden="true" />
        <p>{t('NoteContextSnapshot')}</p>
      </Notebook.ContextNotice>
      {context.instruction && (
        <Notebook.ContextCard>
          <Notebook.ContextCardHeading>
            <ContextSettingsIcon aria-hidden="true" />
            <h4>{t('NoteContextInstructions')}</h4>
          </Notebook.ContextCardHeading>
          <RichNoteContent value={context.instruction} />
        </Notebook.ContextCard>
      )}
      {context.inputs.length > 0 && (
        <Notebook.ContextGroup>
          <Notebook.ContextGroupHeading>
            <h4>{t('NoteContextSources')}</h4>
            <Notebook.ContextCount>{context.inputs.length}</Notebook.ContextCount>
          </Notebook.ContextGroupHeading>
          <Notebook.ContextSources>
            {context.inputs.map((input) => (
              <ContextMenu key={selectionReferenceKey(input.input)}>
                <ContextMenuTrigger
                  render={<Notebook.ContextSource />}
                  onContextMenu={deferContextMenu}
                >
                  <Notebook.ContextCardHeading>
                    <PageIcon aria-hidden="true" />
                    <CapturedInputLink input={input.input} name={input.name} />
                  </Notebook.ContextCardHeading>
                  <Notebook.ContextScope>
                    {t(
                      input.scope.kind === 'document'
                        ? 'NoteWhole'
                        : input.scope.kind === 'blocks'
                          ? 'NoteBlocks'
                          : 'NoteRanges'
                    )}
                  </Notebook.ContextScope>
                  {input.excerpts.map((excerpt) => (
                    <Notebook.ContextExcerpt
                      key={`${excerpt.blockId}-${excerpt.start}-${excerpt.end}`}
                    >
                      {excerpt.text}
                    </Notebook.ContextExcerpt>
                  ))}
                </ContextMenuTrigger>
                <ContextMenuPopup>
                  <CopySubmenu
                    choices={[
                      { label: 'ContextCopySourceName', value: input.name },
                      {
                        label: 'ContextCopyExcerpt',
                        value: input.excerpts.map((excerpt) => excerpt.text).join('\n\n')
                      }
                    ]}
                  />
                </ContextMenuPopup>
              </ContextMenu>
            ))}
          </Notebook.ContextSources>
        </Notebook.ContextGroup>
      )}
      {context.messages.length > 0 && (
        <Notebook.ContextGroup>
          <Notebook.ContextGroupHeading>
            <h4>{t('NoteCapturedNotes')}</h4>
            <Notebook.ContextCount>{context.messages.length}</Notebook.ContextCount>
          </Notebook.ContextGroupHeading>
          <Notebook.ContextTimeline>
            {context.messages.map((message) => (
              <Notebook.ContextEvent key={`${message.messageId}-${message.versionId}`}>
                <Notebook.ContextMarker aria-hidden="true">
                  {message.role === 'user' ? <MessageAuthorIcon /> : <AssistantMessageIcon />}
                </Notebook.ContextMarker>
                <Notebook.ContextCard>
                  <Notebook.ContextCardHeading>
                    <h5>{t(message.role === 'user' ? 'NoteContextYou' : 'AnswerAuthor')}</h5>
                  </Notebook.ContextCardHeading>
                  <RichNoteContent value={message.text} />
                </Notebook.ContextCard>
              </Notebook.ContextEvent>
            ))}
          </Notebook.ContextTimeline>
        </Notebook.ContextGroup>
      )}
      {!context.instruction && context.inputs.length === 0 && context.messages.length === 0 && (
        <Notebook.ContextNotice>
          <ReplyIcon aria-hidden="true" />
          <p>{t('NoteContextEmpty')}</p>
        </Notebook.ContextNotice>
      )}
      {context.excludedMessages > 0 && (
        <Notebook.ContextNotice>
          <ReplyIcon aria-hidden="true" />
          <p>
            {t('NoteExcludedNotes')} {context.excludedMessages}
          </p>
        </Notebook.ContextNotice>
      )}
    </>
  );
}
