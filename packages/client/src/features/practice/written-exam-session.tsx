import { AssistantMessageIcon, BackIcon, CompletedIcon, HelpIcon, SendIcon } from '@study/icons';
import { writtenExamAnswerLimit } from '@study/server/api';
import type { ErrorKind, WrittenExamInput, WrittenExamResult } from '@study/server/api';
import {
  AiActivity,
  Bubble,
  BubbleContent,
  Button,
  ComposerSurface,
  Dialog,
  DialogDismissButton,
  DialogFooter,
  DialogHeading,
  DialogPopup,
  Disclosure,
  Message,
  MessageContent,
  MessageHeader,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  Practice,
  WorkspaceCard,
  WorkspaceSurface
} from '@study/ui';
import { Link, Navigate, useBlocker, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { SubjectIdentity, useListedSubject } from '#client/features/subjects/index.ts';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { toStudyError } from '#client/lib/api/errors.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { EvidenceList } from './material-sources';
import { modelFailureCause, RequestFailure } from './request-failure';
import { PracticeWorkspace } from './workspace';
import { useWrittenExamRequest } from './written-exam-request';
import { useWrittenExamOpening } from './written-exam-state';
import type { ExamOpening } from './written-exam-state';

type Step = WrittenExamInput['step'];

type ExamTurn = Extract<Step, { kind: 'answer' }>['history'][number];

type Prompt = Omit<ExamTurn, 'answer'>;

type ExchangeEntry = Prompt & { answer?: string };

type Summary = Extract<WrittenExamResult, { kind: 'summary' }>;

type Action = 'answer' | 'hint' | 'finish' | 'submit-and-finish';

function requestStep(
  kind: Action,
  concept: string,
  history: ExamTurn[],
  current: Prompt,
  draft: string
): Step | undefined {
  if (kind === 'hint') {
    if (!current.hint) return { kind, concept, history, current, ...(draft ? { draft } : {}) };

    return undefined;
  }

  if (kind === 'finish') return { kind, concept, history };

  if (!draft) return undefined;

  const entry = { ...current, answer: draft };

  return { kind: kind === 'answer' ? 'answer' : 'finish', concept, history: [...history, entry] };
}

function useExamConversation(opening: ExamOpening) {
  const readiness = useAiReadiness('medium');
  const turn = useWrittenExamRequest();
  const [history, setHistory] = useState<ExamTurn[]>([]);
  const [current, setCurrent] = useState<Prompt>({ question: opening.question });
  const [summary, setSummary] = useState<Summary>();
  const [answer, setAnswer] = useState('');
  const [pending, setPending] = useState<Action>();
  const [attempted, setAttempted] = useState<Action>('answer');
  const composer = useRef<HTMLTextAreaElement>(null);
  const draft = answer.trim();
  const blocked = pending !== undefined || readiness !== 'ready';
  const failure = turn.isError ? toStudyError(turn.error).kind : undefined;
  const needsDraft = attempted === 'answer' || attempted === 'submit-and-finish';

  const advance = async (kind: Action) => {
    if (blocked || turn.busy()) return;

    const step = requestStep(kind, opening.concept, history, current, draft);

    if (!step || step.kind === 'start') return;

    setPending(kind);
    setAttempted(kind);

    if (kind === 'answer') composer.current?.focus({ preventScroll: true });
    else composer.current?.blur();

    try {
      const next = await turn.run({ projectId: opening.projectId, inputs: opening.inputs, step });

      if (!next) return;

      if (next.kind === 'hint') setCurrent({ ...current, hint: next.message });

      if (next.kind === 'question') {
        setHistory(step.history);
        setCurrent({ question: next.question, reply: next.reply });
        setAnswer('');
      }

      if (next.kind === 'summary') {
        setHistory(step.history);
        setSummary(next);
      }
    } finally {
      setPending(undefined);
    }
  };

  return {
    history,
    current,
    summary,
    answer,
    setAnswer,
    composer,
    draft,
    readiness,
    blocked,
    pending,
    failure,
    retry: {
      onClick: () => void advance(attempted),
      disabled: blocked || (needsDraft && !draft)
    },
    advance
  };
}

type Conversation = ReturnType<typeof useExamConversation>;

export function WrittenExamPage() {
  const { project } = useSearch({ from: '/practice/written-exam' });
  const { session: opening } = useWrittenExamOpening();
  const [session] = useState(opening);

  if (!session || project !== String(session.opening.projectId))
    return <Navigate to="/practice" search={{ project }} replace />;

  return <WrittenExamSession opening={session.opening} />;
}

function WrittenExamSession({ opening }: { opening: ExamOpening }) {
  const { t } = useI18n();
  const model = useExamConversation(opening);
  const router = useRouter();
  const page = useRef<HTMLElement>(null);
  const owner = useListedSubject(opening.projectId);
  const active = !model.summary;
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      active &&
      (current.pathname !== next.pathname || current.search.project !== next.search.project),
    enableBeforeUnload: active,
    withResolver: true
  });
  const leave = () => router.history.back();
  const { composer } = model;

  useEffect(() => {
    const target = window.matchMedia('(pointer: coarse)').matches ? page : composer;

    target.current?.focus({ preventScroll: true });
  }, [composer]);

  const transcript =
    model.history.at(-1)?.question === model.current.question
      ? model.history
      : [...model.history, model.current];

  return (
    <Practice.ExamPage ref={page} tabIndex={-1} aria-label={t('WrittenExam')}>
      <PracticeWorkspace
        title={opening.concept}
        icon={<AssistantMessageIcon aria-hidden="true" />}
        kind={t('WrittenExam')}
        parentMark={owner && <SubjectIdentity name={owner.name} icon={owner.icon} />}
        parent={
          <Link to="/practice" search={{ project: String(opening.projectId) }}>
            {owner ? owner.name : t('Practice')}
          </Link>
        }
        actions={<ExamAside model={model} inputs={opening.inputs} leave={leave} />}
      >
        <Practice.ExamSession>
          {model.summary ? (
            <ExamResult summary={model.summary} transcript={transcript} />
          ) : (
            <>
              <ExamThread model={model} leave={leave} />
              <ExamComposer model={model} />
            </>
          )}
        </Practice.ExamSession>
      </PracticeWorkspace>
      <ExamExitConfirmation
        open={blocker.status === 'blocked'}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.();
        }}
        exit={() => blocker.proceed?.()}
      />
    </Practice.ExamPage>
  );
}

function ExamExitConfirmation({
  open,
  onOpenChange,
  exit
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exit: () => void;
}) {
  const { t } = useI18n();
  const abandoned = useRef(false);

  useEffect(() => {
    if (open) abandoned.current = false;
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup
        closeLabel={t('Close')}
        showCloseButton={false}
        finalFocus={() => !abandoned.current}
      >
        <DialogHeading title={t('WrittenExamExitTitle')} description={t('WrittenExamExitHelp')} />
        <DialogFooter>
          <DialogDismissButton label={t('WrittenExamContinue')} />
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              abandoned.current = true;
              exit();
            }}
          >
            {t('WrittenExamExit')}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function isAtEnd(scroller: HTMLDivElement) {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 1;
}

function ExamThread({ model, leave }: { model: Conversation; leave: () => void }) {
  const { t } = useI18n();
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const followedTop = useRef(0);
  const [canJump, setCanJump] = useState(false);
  const current = {
    ...model.current,
    answer: model.pending === 'answer' ? model.draft : undefined
  };

  useLayoutEffect(() => {
    const scroller = viewport.current;

    following.current = true;

    if (!scroller) return;

    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });
    followedTop.current = scroller.scrollTop;
  }, [model.current, model.pending, model.failure]);

  useEffect(() => {
    const scroller = viewport.current;

    if (!scroller) return;

    const resize = new ResizeObserver(() => {
      if (following.current) scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });

      following.current = isAtEnd(scroller);
      followedTop.current = scroller.scrollTop;
      setCanJump(!following.current);
    });

    resize.observe(scroller);

    const content = scroller.firstElementChild;

    if (content) resize.observe(content);

    return () => resize.disconnect();
  }, []);

  return (
    <Practice.ExamBody>
      <MessageScrollerProvider defaultScrollPosition="start">
        <MessageScroller>
          <MessageScrollerViewport
            ref={viewport}
            aria-label={t('WrittenExamConversation')}
            preserveScrollOnPrepend={false}
            onScroll={({ currentTarget }) => {
              // A followed scroll can report after another resize and before its observer. The
              // reader has not moved then, so the new size must not count as leaving the end.
              if (following.current && currentTarget.scrollTop === followedTop.current) return;

              following.current = isAtEnd(currentTarget);
              followedTop.current = currentTarget.scrollTop;
              setCanJump(!following.current);
            }}
          >
            <MessageScrollerContent aria-label={t('WrittenExamConversation')}>
              {model.history.map((entry) => (
                <Exchange key={entry.question} entry={entry} />
              ))}
              <Exchange
                key={current.question}
                entry={current}
                askingHint={model.pending === 'hint'}
              />
              {model.pending && (
                <MessageScrollerItem>
                  <AiActivity label={t('WrittenExamThinking')} />
                </MessageScrollerItem>
              )}
              {model.failure && !model.pending && (
                <MessageScrollerItem>
                  <TurnFailure model={model} kind={model.failure} leave={leave} />
                </MessageScrollerItem>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          {canJump && <MessageScrollerButton aria-label={t('JumpToLatest')} />}
        </MessageScroller>
      </MessageScrollerProvider>
    </Practice.ExamBody>
  );
}

function TurnFailure({
  model,
  kind,
  leave
}: {
  model: Conversation;
  kind: ErrorKind;
  leave: () => void;
}) {
  const { t } = useI18n();
  const { readiness, retry } = model;

  if (kind === 'not_found')
    return (
      <RequestFailure
        title={t('WrittenExamSourceUnavailable')}
        kind={kind}
        readiness={readiness}
        retry={retry}
        alternative={{ label: t('WrittenExamExit'), onClick: leave }}
      />
    );

  return (
    <RequestFailure
      title={t('WrittenExamTurnError')}
      cause={modelFailureCause(kind)}
      kind={kind}
      readiness={readiness}
      retry={retry}
    />
  );
}

function Exchange({ entry, askingHint }: { entry: ExchangeEntry; askingHint?: boolean }) {
  const { t } = useI18n();

  return (
    <>
      <MessageScrollerItem messageId={entry.question}>
        <ExamMessage text={[entry.reply, entry.question].filter(Boolean).join('\n\n')} />
      </MessageScrollerItem>
      {(entry.hint || askingHint) && (
        <MessageScrollerItem messageId={`${entry.question}:hint-request`}>
          <ExamMessage fromLearner text={t('WrittenExamHintRequest')} />
        </MessageScrollerItem>
      )}
      {entry.hint && (
        <MessageScrollerItem messageId={`${entry.question}:hint`}>
          <ExamMessage text={entry.hint} />
        </MessageScrollerItem>
      )}
      {entry.answer && (
        <MessageScrollerItem messageId={`${entry.question}:answer`}>
          <ExamMessage fromLearner text={entry.answer} />
        </MessageScrollerItem>
      )}
    </>
  );
}

function ExamMessage({ text, fromLearner = false }: { text: string; fromLearner?: boolean }) {
  const { t } = useI18n();
  const label = t(fromLearner ? 'NoteContextYou' : 'WrittenExamExaminer');

  return (
    <Message align={fromLearner ? 'end' : 'start'} role="article" aria-label={label}>
      <MessageContent>
        <MessageHeader>{label}</MessageHeader>
        <Bubble align={fromLearner ? 'end' : 'start'} variant={fromLearner ? 'muted' : 'ghost'}>
          <BubbleContent>{text}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

function ExamAside({
  model,
  inputs,
  leave
}: {
  model: Conversation;
  inputs: ExamOpening['inputs'];
  leave: () => void;
}) {
  const { t } = useI18n();
  const active = !model.summary;

  return (
    <>
      {active && (
        <WorkspaceCard.Group>
          <WorkspaceCard.Item
            disabled={model.blocked || !!model.current.hint}
            onClick={() => void model.advance('hint')}
          >
            <HelpIcon aria-hidden="true" />
            <span>{t('WrittenExamHint')}</span>
          </WorkspaceCard.Item>
          <WorkspaceCard.Item disabled={model.blocked} onClick={() => void model.advance('finish')}>
            <CompletedIcon aria-hidden="true" />
            <span>{t('WrittenExamFinish')}</span>
          </WorkspaceCard.Item>
          {model.draft && (
            <WorkspaceCard.Item
              disabled={model.blocked}
              onClick={() => void model.advance('submit-and-finish')}
            >
              <SendIcon aria-hidden="true" />
              <span>{t('WrittenExamSubmitAndFinish')}</span>
            </WorkspaceCard.Item>
          )}
        </WorkspaceCard.Group>
      )}
      <WorkspaceCard.Group>
        <WorkspaceCard.Caption>{t('PracticeEvidence')}</WorkspaceCard.Caption>
        <EvidenceList inputs={inputs} />
      </WorkspaceCard.Group>
      <WorkspaceCard.Group>
        <WorkspaceCard.Item onClick={leave}>
          <BackIcon aria-hidden="true" />
          <span>{t(active ? 'WrittenExamExit' : 'BackToPractice')}</span>
        </WorkspaceCard.Item>
      </WorkspaceCard.Group>
    </>
  );
}

function ExamComposer({ model }: { model: Conversation }) {
  const { t } = useI18n();

  return (
    <Practice.ExamAnswer
      onSubmit={(event) => {
        event.preventDefault();
        void model.advance('answer');
      }}
    >
      <ComposerSurface.Root>
        <ComposerSurface.Input
          ref={model.composer}
          aria-label={t('StudyChatMessage')}
          placeholder={t('WrittenExamComposer')}
          value={model.answer}
          rows={1}
          maxLength={writtenExamAnswerLimit}
          readOnly={model.pending !== undefined}
          onChange={(event) => model.setAnswer(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;

            event.preventDefault();
            void model.advance('answer');
          }}
        />
        <WorkspaceSurface.ComposerSubmit
          type="submit"
          disabled={model.blocked || !model.draft}
          aria-label={t('SendMessage')}
        >
          <SendIcon aria-hidden="true" />
        </WorkspaceSurface.ComposerSubmit>
      </ComposerSurface.Root>
      <AiReadinessNotice tier="medium" state={model.readiness} />
    </Practice.ExamAnswer>
  );
}

function ExamResult({
  summary,
  transcript
}: {
  summary: Summary;
  transcript: readonly ExchangeEntry[];
}) {
  const { t } = useI18n();
  const prompt = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    prompt.current?.focus();
  }, []);

  return (
    <>
      <Practice.ExamResult>
        <Practice.ExamPrompt ref={prompt} tabIndex={-1}>
          {t(summary.understood ? 'WrittenExamUnderstood' : 'WrittenExamNeedsReview')}
        </Practice.ExamPrompt>
        <Practice.ExamFeedback>{summary.feedback}</Practice.ExamFeedback>
        <Disclosure summary={t('WrittenExamHistory')}>
          <MessageScrollerProvider defaultScrollPosition="start">
            <Practice.ExamTranscript>
              {transcript.map((entry) => (
                <Exchange key={entry.question} entry={entry} />
              ))}
            </Practice.ExamTranscript>
          </MessageScrollerProvider>
        </Disclosure>
      </Practice.ExamResult>
    </>
  );
}
