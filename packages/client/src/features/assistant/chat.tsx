import {
  ContextSettingsIcon,
  FileSourceIcon,
  FlashcardsIcon,
  GraduationCapIcon,
  ScrollToLatestIcon
} from '@study/icons';
import type { Project } from '@study/server/api';
import {
  Assistant,
  Button,
  ContextUsage,
  ErrorState,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  RetryButton
} from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';

import {
  DictationButton,
  DictationSubmissionScope,
  useTextDictation
} from '#client/features/voice/index.ts';
import { AiFailureActions, aiFailureMessage, providerRefusal } from '#client/lib/ai-failure.tsx';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { AssistantMessage } from './message';
import type { useAssistant } from './use-assistant';
import type { useAssistantComposer } from './use-composer';

type Model = ReturnType<typeof useAssistant>;

type ComposerModel = Model & ReturnType<typeof useAssistantComposer>;

type Subject = Project;

/**
 * The page variant offers starting points for the chat's subject; the notebook-scoped
 * variant explains what the assistant can see instead.
 */
export function AssistantThread({
  model,
  scoped = false,
  subject,
  onSuggest
}: {
  model: Model;
  scoped?: boolean;
  subject?: Subject;
  onSuggest?: (prompt: string) => void;
}) {
  const { t } = useI18n();

  return (
    <Assistant.Thread>
      <MessageScrollerProvider
        key={String(model.note.data?.id)}
        autoScroll
        defaultScrollPosition="last-anchor"
      >
        <MessageScroller>
          <MessageScrollerViewport data-notebook-scroll-host aria-label={t('Assistant')}>
            <MessageScrollerContent aria-label={t('Assistant')}>
              <ThreadLoad model={model} />
              {!!model.history.data?.next && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={model.history.isFetching}
                  onClick={model.history.fetchNextPage}
                >
                  {t('AssistantEarlier')}
                </Button>
              )}
              {model.history.isSuccess && model.messages.length === 0 && (
                <Assistant.Empty
                  title={t('StudyChatEmptyTitle')}
                  description={t(scoped ? 'NoteAssistantDescription' : 'AssistantEmptyDescription')}
                >
                  {!scoped && onSuggest && (
                    <AssistantSuggestions subject={subject} onSuggest={onSuggest} />
                  )}
                </Assistant.Empty>
              )}
              {model.messages.map((message) => (
                <MessageScrollerItem
                  key={String(message.id)}
                  messageId={String(message.id)}
                  scrollAnchor={message.role === 'user'}
                >
                  <AssistantMessage message={message} />
                </MessageScrollerItem>
              ))}
              <SendFailure model={model} />
              {model.stopFailed && (
                <ErrorState layout="inline" title={t('AssistantActionFailed')} />
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton aria-label={t('JumpToLatest')}>
            <ScrollToLatestIcon aria-hidden="true" />
          </MessageScrollerButton>
        </MessageScroller>
      </MessageScrollerProvider>
    </Assistant.Thread>
  );
}

/** A failed read offers a retry; a first read shows the chat's skeleton. */
function ThreadLoad({ model }: { model: Model }) {
  const { t } = useI18n();
  const title = model.note.data?.title;

  if (model.error)
    return (
      <ErrorState
        layout="inline"
        title={t('AssistantLoadFailed')}
        action={
          <RetryButton size="sm" variant="outline" label={t('Retry')} onClick={model.retry} />
        }
      />
    );

  if (!model.history.isPending) return null;

  return (
    <Assistant.Skeleton label={title ? t('AssistantOpening', { title }) : t('AssistantLoading')} />
  );
}

/** A refused send keeps its text in the composer; sending it again repeats the same request. */
function SendFailure({ model }: { model: Model }) {
  const { t } = useI18n();

  if (!model.sendError) return null;

  const kind = providerRefusal(model.sendError);
  const cause = aiFailureMessage(kind);

  return (
    <Assistant.Failure
      title={t('AssistantSendFailed')}
      description={
        cause ? `${t(cause)} ${t('AssistantDraftKept')}` : t('AssistantSendFailedDescription')
      }
      actions={
        <AiFailureActions
          kind={kind}
          retry={{
            label: t('AssistantSendAgain'),
            disabled: model.blocked,
            onClick: model.send
          }}
        />
      }
    />
  );
}

/** Subject-specific starting points appear only once their subject and latest source are known. */
function AssistantSuggestions({
  subject,
  onSuggest
}: {
  subject?: Subject;
  onSuggest: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const sources = useQuery(
    orpc.sources.list.queryOptions({
      input: subject ? { projectId: subject.id, limit: 1 } : skipToken
    })
  );
  const source = sources.data?.items[0]?.name;

  return (
    <>
      <Assistant.Suggestion
        icon={<FlashcardsIcon aria-hidden="true" />}
        title={t('AssistantSuggestDueTitle')}
        description={t('AssistantSuggestDueDescription')}
        onClick={() => onSuggest(t('AssistantSuggestDuePrompt'))}
      />
      {subject && source && (
        <Assistant.Suggestion
          icon={<FileSourceIcon aria-hidden="true" />}
          title={t('AssistantSuggestSummaryTitle', { source })}
          description={t('AssistantSuggestSummaryDescription', { subject: subject.name })}
          onClick={() =>
            onSuggest(t('AssistantSuggestSummaryPrompt', { source, subject: subject.name }))
          }
        />
      )}
      <Assistant.Suggestion
        icon={<ContextSettingsIcon aria-hidden="true" />}
        title={t('AssistantSuggestLighterTitle')}
        description={t('AssistantSuggestLighterDescription')}
        onClick={() => onSuggest(t('AssistantSuggestLighterPrompt'))}
      />
      {subject && (
        <Assistant.Suggestion
          icon={<GraduationCapIcon aria-hidden="true" />}
          title={t('AssistantSuggestQuizTitle', { subject: subject.name })}
          description={t('AssistantSuggestQuizDescription')}
          onClick={() => onSuggest(t('AssistantSuggestQuizPrompt', { subject: subject.name }))}
        />
      )}
    </>
  );
}

/** While a reply runs, the send control becomes the stop control for that reply. */
export function AssistantComposer({ model }: { model: ComposerModel }) {
  const { t } = useI18n();
  const dictation = useTextDictation({
    value: model.draft,
    onChange: model.setDraft,
    input: model.input
  });
  const used = model.context.data
    ? model.context.data.estimatedTokens + Math.ceil(model.draft.length / 4)
    : 0;

  return (
    <Assistant.Composer>
      <textarea
        id={model.inputId}
        ref={model.input}
        rows={1}
        aria-label={t('StudyChatMessage')}
        aria-describedby={model.hintId}
        placeholder={t('StudyChatPlaceholder')}
        value={model.draft}
        disabled={!model.history.isSuccess}
        onChange={(event) => model.setDraft(event.target.value)}
        onKeyDown={model.onKeyDown}
      />
      <span id={model.hintId} hidden>
        {t('StudyChatSendHint')}
      </span>
      <Assistant.ComposerFooter>
        <DictationSubmissionScope value={model.submission.scope}>
          <DictationButton
            targetKey={model.note.data?.id}
            {...dictation}
            disabled={!model.history.isSuccess || model.mutation.isPending}
          />
        </DictationSubmissionScope>
        {model.context.data && (
          <ContextUsage
            value={used}
            max={model.context.data.maxTokens}
            label={t('AssistantContextUsage', { used, max: model.context.data.maxTokens })}
          />
        )}
        {model.canStop ? (
          <Assistant.Send
            busy
            aria-label={t('AssistantStop')}
            disabled={model.stopping}
            onClick={model.stop}
          />
        ) : (
          <Assistant.Send
            aria-label={t('SendMessage')}
            disabled={model.blocked || model.submission.blocked || !model.draft.trim()}
            onClick={model.send}
          />
        )}
        {!model.setupExplained && (
          <AiReadinessNotice tier="smart" state={model.readiness} appearance="plain" />
        )}
      </Assistant.ComposerFooter>
    </Assistant.Composer>
  );
}
