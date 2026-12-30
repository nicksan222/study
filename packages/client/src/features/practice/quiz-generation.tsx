import {
  PageIcon,
  MatchingIcon,
  QuizIcon,
  FlashcardsIcon,
  OptionsIcon,
  OrderingIcon,
  FillBlankIcon,
  TrueFalseIcon,
  AssistantIcon,
  CompletedIcon,
  VideoSourceIcon
} from '@study/icons';
import {
  contentInputKey,
  defaultQuizSettings,
  studyNotesInstructionLimit,
  practiceGenerationSettings,
  writtenExamTopicLimit
} from '@study/server/api';
import type {
  PageVersionId,
  ProjectId,
  ContentInput,
  MaterialGenerationInput,
  WrittenExamInput,
  QuizSettings,
  StudyNotesRequest
} from '@study/server/api';
import {
  Button,
  RetryButton,
  SearchField,
  Dialog,
  DialogTrigger,
  DialogPopup,
  DialogFooter,
  DialogDismissButton,
  DialogHeading,
  Input,
  Label,
  ErrorState,
  Practice,
  Settings
} from '@study/ui';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import type { SetStateAction } from 'react';
import { Fragment, useState, useCallback, useEffect, useId, useRef } from 'react';

import { usePageBrowse } from '#client/features/pages/use-page-browse.ts';
import {
  DictationSubmissionScope,
  DictationTextarea,
  useDictationSubmission
} from '#client/features/voice/index.ts';
import { AiActionButton as AiButton } from '#client/lib/ai-action-button.tsx';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { toStudyError } from '#client/lib/api/errors.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { ShortsGenerationFields, useShortsGeneration } from '../shorts';
import { GenerationWatcher } from './generation-watcher';
import { MaterialInputPicker } from './material-input-picker';
import { NoteInputPicker } from './note-input-picker';
import { QuizInputPicker } from './quiz-input-picker';
import { maximumSources } from './source-selection-toggle';
import { useWrittenExamRequest } from './written-exam-request';
import type { TrackExamRequest } from './written-exam-request';
import { useWrittenExamOpening } from './written-exam-state';
import type { ExamOpening } from './written-exam-state';

export function QuizGenerationAction({ projectId }: { projectId?: ProjectId }) {
  return <GenerationDialog projectId={projectId} launcher="inline" />;
}

/** Starts practice generation from a note's context card. */
export function NotePracticeGenerationAction({ projectId }: { projectId: ProjectId }) {
  return <GenerationDialog projectId={projectId} launcher="card" />;
}

/** Starts practice generation from the Practice landing. */
export function PracticeLandingGenerationAction({ projectId }: { projectId?: ProjectId }) {
  return <GenerationDialog key={String(projectId)} projectId={projectId} launcher="page" />;
}

/** Starts shorts from their feed, with the format already chosen. */
export function ShortsGenerationAction({
  projectId,
  launcher,
  onOpenChange
}: {
  projectId?: ProjectId;
  launcher: 'shorts' | 'shortsPage';
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <GenerationDialog
      key={String(projectId)}
      projectId={projectId}
      launcher={launcher}
      initialKind="shorts"
      onOpenChange={onOpenChange}
    />
  );
}

export function PracticeGenerationAction({
  projectId,
  disabled
}: {
  projectId?: ProjectId;
  disabled?: boolean;
}) {
  const inExam = useLocation({ select: ({ pathname }) => pathname === '/practice/written-exam' });

  if (inExam) return null;

  return <GenerationDialog key={String(projectId)} projectId={projectId} disabled={disabled} />;
}

function useGenerationDialog(onOpenChange?: (open: boolean) => void) {
  const [open, setOpen] = useState(false);
  const session = useRef(0);
  const request = useRef<AbortController | undefined>(undefined);
  const trigger = useRef<HTMLButtonElement>(null);
  const launchHref = useRef<string | undefined>(undefined);
  const router = useRouter();
  const instance = session.current;
  const close = useCallback(() => {
    session.current++;
    request.current?.abort();
    request.current = undefined;
    launchHref.current = undefined;
    setOpen(false);
    onOpenChange?.(false);
  }, [onOpenChange]);

  useEffect(
    () =>
      router.subscribe('onBeforeNavigate', ({ hrefChanged }) => {
        if (hrefChanged && launchHref.current !== undefined) close();
      }),
    [close, router]
  );

  return {
    open,
    instance,
    trigger,
    changeOpen: (next: boolean) => {
      if (next) {
        launchHref.current = router.history.location.href;
        setOpen(true);
        onOpenChange?.(true);
      } else close();
    },
    trackRequest: (controller: AbortController | undefined) => {
      if (session.current === instance) request.current = controller;
    },
    closeAccepted: () => {
      if (session.current !== instance || launchHref.current !== router.history.location.href)
        return false;

      close();

      return true;
    }
  } as const;
}

/** A sidebar launcher can be hidden by a viewport change while its dialog is open. */
function focusAfterGeneration(trigger: HTMLButtonElement | null) {
  const drawer = trigger?.closest('[hidden]')?.querySelector<HTMLElement>('nav[id]');

  if (!drawer) return trigger ?? true;

  return (
    drawer.ownerDocument.querySelector<HTMLElement>(
      `main button[aria-controls="${CSS.escape(drawer.id)}"]`
    ) ?? true
  );
}

const appearances = {
  inline: {
    size: 'default',
    variant: 'outline',
    action: 'PracticeGenerateFromPages',
    text: true,
    mark: true
  },
  card: {
    size: 'default',
    variant: 'ghost-muted',
    action: 'PracticeGenerate',
    text: true,
    mark: true
  },
  // The landing's primary call to action is a plain text button on the board.
  page: {
    size: 'default',
    variant: 'default',
    action: 'PracticeGenerate',
    text: true,
    mark: false
  },
  shorts: {
    size: 'sm',
    variant: 'outline',
    action: 'ShortsCreate',
    text: true,
    mark: true
  },
  shortsPage: {
    size: 'default',
    variant: 'default',
    action: 'ShortsCreate',
    text: true,
    mark: false
  },
  sidebar: {
    size: 'icon',
    variant: 'ghost-muted',
    action: 'PracticeGenerate',
    text: false,
    mark: true
  }
} as const;

type Launcher = keyof typeof appearances;

function restoreLauncherFocus(launcher: Launcher) {
  const trigger = document.querySelector<HTMLButtonElement>(
    `button[data-written-exam-launcher="${launcher}"]`
  );
  const target = focusAfterGeneration(trigger);

  if (target !== true) target.focus({ preventScroll: true });
}

function GenerationDialog({
  projectId,
  launcher = 'sidebar',
  initialKind = 'quiz',
  disabled,
  onOpenChange
}: {
  projectId?: ProjectId;
  launcher?: Launcher;
  initialKind?: GenerationKind;
  disabled?: boolean;
  onOpenChange?: ((open: boolean) => void) | undefined;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { setSession } = useWrittenExamOpening();
  const origin = useLocation({ select: ({ href }) => href });
  const enteringExam = useRef(false);
  const appearance = appearances[launcher];
  const label = t(appearance.action);
  const dialog = useGenerationDialog(onOpenChange);
  const [requests, setRequests] = useState<string[]>([]);
  const settled = useCallback(
    (id: string) => setRequests((current) => current.filter((request) => request !== id)),
    []
  );

  const openExam = (opening: ExamOpening) => {
    if (!dialog.closeAccepted()) return;

    enteringExam.current = true;
    setSession({
      opening,
      origin,
      restoreFocus: () => restoreLauncherFocus(launcher)
    });
    void navigate({
      to: '/practice/written-exam',
      search: { project: String(opening.projectId) }
    });
  };

  const openAccepted = (to: '/practice/study-notes' | '/practice/shorts') => {
    if (projectId === undefined || !dialog.closeAccepted()) return;

    void navigate({ to, search: { project: String(projectId) } });
  };

  return (
    <Dialog
      open={dialog.open}
      onOpenChange={(open) => {
        if (open) enteringExam.current = false;

        dialog.changeOpen(open);
      }}
    >
      <DialogTrigger
        render={
          <AiButton
            ref={dialog.trigger}
            data-written-exam-launcher={launcher}
            className={launcher === 'card' ? 'ui-workspace-card-item' : undefined}
            tier="medium"
            provider="configured-or-chatgpt"
            size={appearance.size}
            variant={appearance.variant}
            mark={appearance.mark}
            label={label}
            disabled={disabled || projectId === undefined}
            disabledReason={projectId === undefined ? t('PracticeChooseSubject') : undefined}
            pending={requests.length > 0}
            workingLabel={t('QuizGenerating')}
          >
            {appearance.text && <span>{label}</span>}
          </AiButton>
        }
      />
      <DialogPopup
        keepMounted
        finalFocus={() => !enteringExam.current && focusAfterGeneration(dialog.trigger.current)}
        closeLabel={t('Close')}
        variant="practice-generation"
        bottomStickOnMobile={false}
      >
        <DialogHeading title={t('PracticeGenerate')} description={t('PracticeGenerateHelp')} />
        {dialog.open && (
          <GenerationPanel
            key={dialog.instance}
            projectId={projectId}
            accepted={(id) => {
              setRequests((current) => [...current, id]);
              dialog.closeAccepted();
            }}
            initialKind={initialKind}
            notesAccepted={() => openAccepted('/practice/study-notes')}
            shortsAccepted={() => openAccepted('/practice/shorts')}
            examOpened={openExam}
            trackRequest={dialog.trackRequest}
          />
        )}
      </DialogPopup>
      {requests.map((id) => (
        <GenerationWatcher key={id} id={id} settled={settled} />
      ))}
    </Dialog>
  );
}

const exerciseKinds = [
  { kind: 'quiz', label: 'SidebarQuiz', icon: QuizIcon, help: 'PracticeQuizHelp' },
  { kind: 'flashcards', label: 'Flashcards', icon: FlashcardsIcon, help: 'PracticeFlashcardsHelp' },
  {
    kind: 'fill_blank',
    label: 'PracticeFillBlank',
    icon: FillBlankIcon,
    help: 'PracticeFillBlankHelp'
  },
  { kind: 'ordering', label: 'PracticeOrdering', icon: OrderingIcon, help: 'PracticeOrderingHelp' },
  { kind: 'matching', label: 'PracticeMatching', icon: MatchingIcon, help: 'PracticeMatchingHelp' },
  {
    kind: 'true_false',
    label: 'PracticeTrueFalse',
    icon: TrueFalseIcon,
    help: 'PracticeTrueFalseHelp'
  }
] as const;

const studyKinds = [
  {
    kind: 'study_notes',
    label: 'PracticeStudyNotes',
    icon: PageIcon,
    help: 'PracticeStudyNotesHelp'
  },
  { kind: 'shorts', label: 'Shorts', icon: VideoSourceIcon, help: 'ShortsHelp' },
  { kind: 'exam', label: 'WrittenExam', icon: AssistantIcon, help: 'WrittenExamHelp' }
] as const;

const generationGroups = [
  { label: 'PracticeGenerateExercises', kinds: exerciseKinds },
  { label: 'PracticeGenerateStudy', kinds: studyKinds }
] as const;

const generationKinds = [...exerciseKinds, ...studyKinds];

type GenerationKind = (typeof generationKinds)[number]['kind'];

/** Kinds that are not built from the saved quiz preferences. */
type StudyKind = (typeof studyKinds)[number]['kind'];

const isStudyKind = (kind: GenerationKind): kind is StudyKind =>
  studyKinds.some((entry) => entry.kind === kind);

function quizConfiguration(kind: Exclude<GenerationKind, StudyKind>, settings: QuizSettings) {
  if (kind === 'flashcards') return undefined;

  const configuration = kind === 'quiz' ? settings : practiceGenerationSettings(settings, kind);

  return {
    questionCount: configuration.questionCount,
    choiceCount: settings.choiceCount,
    questionKind:
      kind === 'quiz' ? (settings.questionKind === 'all' ? 'mixed' : settings.questionKind) : kind,
    difficulty: configuration.difficulty
  } as const;
}

function useExamOpening(opened: (opening: ExamOpening) => void, track: TrackExamRequest) {
  const [topic, setTopic] = useState('');
  const exam = useWrittenExamRequest(track);
  const startExam = async (request: Pick<WrittenExamInput, 'projectId' | 'inputs'>) => {
    const focus = topic.trim();
    const step = { kind: 'start' as const, ...(focus ? { topic: focus } : {}) };
    const result = await exam.run({ ...request, step });

    if (result?.kind === 'opening')
      opened({ ...request, concept: result.concept, question: result.question });
  };

  return {
    ...exam,
    topic,
    startExam,
    changeTopic: (value: string) => {
      exam.reset();
      setTopic(value);
    }
  };
}

function useStudyNotesGeneration(accepted: () => void, fallbackTitle: string) {
  const pending = useRef<{ intent: string; key: string } | undefined>(undefined);
  const [title, setTitle] = useState('');

  const request = useMutation({
    mutationFn: async (draft: Omit<StudyNotesRequest, 'key' | 'title'>) => {
      const input = { ...draft, title: title.trim() || fallbackTitle };
      const intent = JSON.stringify({
        ...input,
        projectId: String(input.projectId),
        inputs: input.inputs.map(contentInputKey)
      });
      const key = pending.current?.intent === intent ? pending.current.key : crypto.randomUUID();

      pending.current = { intent, key };
      const result = await orpc.pages.generateStudyNotes.call({ ...input, key });

      accepted();

      return result;
    }
  });

  return { ...request, title, setTitle };
}

function useGenerationReadiness(isExam: boolean) {
  return useAiReadiness('medium', isExam ? 'chatgpt' : undefined);
}

function useGenerationQuizSettings(kind: GenerationKind) {
  const enabled = !isStudyKind(kind);
  const query = useQuery(
    orpc.settings.quizSettings.queryOptions({ input: enabled ? {} : skipToken })
  );

  return {
    ...query,
    ready: !enabled || query.isSuccess,
    failed: enabled && query.isError
  };
}

function useMaterialGeneration(accepted: (id: string) => void) {
  return useMutation({
    mutationFn: async (input: MaterialGenerationInput) => {
      const result = await orpc.materials.requestMaterialGeneration.call(input);

      accepted(result.id);

      return result;
    }
  });
}

type MaterialKind = Exclude<GenerationKind, 'exam' | 'shorts' | 'study_notes'>;

/** Everything but exams, shorts and study notes is generated as a quiz or a set of flashcards. */
function startGeneration(
  kind: GenerationKind,
  starters: {
    exam: () => unknown;
    shorts: () => unknown;
    studyNotes: () => unknown;
    material: (kind: MaterialKind) => unknown;
  }
) {
  if (kind === 'exam') return void starters.exam();

  if (kind === 'shorts') return void starters.shorts();

  if (kind === 'study_notes') return void starters.studyNotes();

  starters.material(kind);
}

function materialFormat(kind: MaterialKind, instruction: string, settings = defaultQuizSettings) {
  return {
    instruction: instruction.trim() || undefined,
    kind: kind === 'flashcards' ? ('flashcards' as const) : ('quiz' as const),
    quizConfig: quizConfiguration(kind, settings)
  };
}

/** Shorts can be made from a topic alone; everything else needs something to read. */
function enoughInputs(kind: GenerationKind, inputs: ContentInput[], shortsReady: boolean) {
  return inputs.length <= maximumSources && (kind === 'shorts' ? shortsReady : inputs.length > 0);
}

/** Build document-grounded requests using the selected practice format. */
function useGeneration({
  projectId,
  initialKind,
  accepted,
  notesAccepted,
  shortsAccepted,
  examOpened,
  trackRequest
}: GenerationPanelProps) {
  const { t, locale } = useI18n();
  const [kind, setKind] = useState(initialKind);
  const submission = useDictationSubmission();
  const [instruction, setInstruction] = useState('');
  const [capturePending, setCapturePending] = useState(false);
  const { pages, inputs, setInputs } = useGenerationPages(projectId);
  const isExam = kind === 'exam';
  const isStudyNotes = kind === 'study_notes';
  const studyNotes = useStudyNotesGeneration(notesAccepted, t('PracticeStudyNotesTitle'));
  const shorts = useShortsGeneration(shortsAccepted);
  const readiness = useGenerationReadiness(isExam);
  const preferences = useGenerationQuizSettings(kind);
  const exam = useExamOpening(examOpened, trackRequest);
  const start = useMaterialGeneration(accepted);
  const busy = [start, exam, studyNotes, shorts].some((action) => action.isPending);
  const instructionTooLong = isStudyNotes && instruction.length > studyNotesInstructionLimit;
  const option = generationKinds.find((entry) => entry.kind === kind)!;
  const canStart =
    readiness === 'ready' &&
    ![busy, capturePending, instructionTooLong].some(Boolean) &&
    enoughInputs(kind, inputs, shorts.ready) &&
    preferences.ready;

  const create = () => {
    if (!canStart || projectId === undefined || submission.isBlocked()) return;

    startGeneration(kind, {
      exam: () => exam.startExam({ projectId, inputs: [...inputs] }),
      shorts: () => shorts.start(projectId, inputs),
      studyNotes: () =>
        studyNotes.mutate({
          projectId,
          inputs,
          language: locale,
          instruction: instruction.trim()
        }),
      material: (materialKind) =>
        start.mutate({
          projectId,
          title: t(option.label),
          autoTitle: true,
          inputs,
          ...materialFormat(materialKind, instruction, preferences.data)
        })
    });
  };

  return {
    readiness,
    kind,
    setKind,
    option,
    instruction,
    setInstruction,
    setCapturePending,
    instructionTooLong,
    inputSelectionBusy: busy || capturePending,
    pages,
    inputs,
    setInputs: (update: SetStateAction<ContentInput[]>) => {
      exam.reset();
      setInputs(update);
    },
    preferences,
    start,
    studyNotes,
    isStudyNotes,
    shorts,
    isShorts: kind === 'shorts',
    exam,
    isExam,
    busy,
    canStart,
    submission,
    create
  };
}

type GenerationModel = ReturnType<typeof useGeneration>;

type GenerationPanelProps = {
  projectId?: ProjectId;
  initialKind: GenerationKind;
  accepted: (id: string) => void;
  notesAccepted: () => void;
  shortsAccepted: () => void;
  examOpened: (opening: ExamOpening) => void;
  trackRequest: TrackExamRequest;
};

/** Offer localized practice modes alongside the selected source pages. */
function GenerationPanel(props: GenerationPanelProps) {
  const { projectId } = props;
  const { t, count } = useI18n();
  const model = useGeneration(props);
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();

  return (
    <>
      <Practice.GenerationLayout>
        <Practice.GenerationBrief>
          <Settings.Section>
            <GenerationKinds model={model} />
          </Settings.Section>
          <GenerationSettings model={model} projectId={projectId} />
        </Practice.GenerationBrief>
        <Practice.GenerationPages>
          <Practice.SourceInputs>
            <Practice.SourcesHeading>
              <h3>{t('QuizChooseInputs')}</h3>
              <Practice.MutedText>
                {t('PracticeSourcesSelected', {
                  count: model.inputs.length,
                  limit: maximumSources
                })}
              </Practice.MutedText>
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('PracticeClearSources')}
                disabled={model.inputSelectionBusy || model.inputs.length === 0}
                onClick={() => model.setInputs([])}
              >
                {t('PracticeClear')}
              </Button>
            </Practice.SourcesHeading>
            <SearchField
              value={search}
              aria-label={t('PracticeSearchSources')}
              placeholder={t('PracticeSearchSources')}
              onChange={(event) => setSearch(event.target.value)}
            />
            {projectId !== undefined && (
              <>
                <NoteInputPicker
                  project={projectId}
                  query={query}
                  inputs={model.inputs}
                  onChange={model.setInputs}
                  disabled={model.inputSelectionBusy}
                  onCapturePending={model.setCapturePending}
                />
                <MaterialInputPicker
                  project={projectId}
                  query={query}
                  inputs={model.inputs}
                  onChange={model.setInputs}
                  disabled={model.inputSelectionBusy}
                />
              </>
            )}
            <QuizInputPicker
              pages={model.pages}
              query={query}
              inputs={model.inputs}
              onChange={model.setInputs}
              disabled={model.inputSelectionBusy}
            />
          </Practice.SourceInputs>
        </Practice.GenerationPages>
      </Practice.GenerationLayout>
      <Practice.GenerationStatus>
        <AiReadinessNotice
          state={model.readiness}
          setupLabel={model.isExam ? t('WrittenExamChatGptSetup') : undefined}
        />
        <GenerationStatus model={model} />
      </Practice.GenerationStatus>
      <DialogFooter>
        {!model.isExam && model.inputs.length > 0 && (
          <Practice.FooterNote>
            {t('PracticeGenerateBackground', {
              sources: count('source', model.inputs.length)
            })}
          </Practice.FooterNote>
        )}
        <DialogDismissButton label={t('Close')} disabled={model.exam.isPending} />
        <GenerationAction model={model} />
      </DialogFooter>
    </>
  );
}

function GenerationKinds({ model }: { model: GenerationModel }) {
  const { t } = useI18n();

  return (
    <Settings.ChoiceGroup label={t('PracticeGenerateKind')}>
      {generationGroups.map((group) => (
        <Fragment key={group.label}>
          <Practice.GenerationGroupLabel>{t(group.label)}</Practice.GenerationGroupLabel>
          {group.kinds.map(({ kind, label, help, icon: Icon }) => (
            <Settings.Choice
              key={kind}
              label={t(label)}
              description={t(help)}
              selected={model.kind === kind}
              disabled={model.busy}
              onSelect={() => model.setKind(kind)}
            >
              <Practice.GenerationKindIcon>
                <Icon aria-hidden="true" />
              </Practice.GenerationKindIcon>
              {model.kind === kind && <CompletedIcon aria-hidden="true" />}
            </Settings.Choice>
          ))}
        </Fragment>
      ))}
    </Settings.ChoiceGroup>
  );
}

/** The selected kind's settings: a summary of what will be generated and optional instructions. */
function GenerationSettings({
  model,
  projectId
}: {
  model: GenerationModel;
  projectId?: ProjectId;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const chips = useGenerationChips(model);
  const customizable = !model.isExam && !model.isShorts;

  return (
    <Practice.GenerationSettings>
      <Practice.GenerationSettingsHeader>
        <Practice.GenerationSettingsTitle>
          {t('PracticeKindSettings', { kind: t(model.option.label) })}
        </Practice.GenerationSettingsTitle>
        {customizable && (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((current) => !current)}
          >
            <OptionsIcon aria-hidden="true" />
            {t('PracticeCustomize')}
          </Button>
        )}
      </Practice.GenerationSettingsHeader>
      {model.isExam && <ExamTopicField model={model} />}
      {model.isShorts && <ShortsGenerationFields shorts={model.shorts} disabled={model.busy} />}
      <Practice.GenerationChips>
        {chips.map((chip) => (
          <Practice.GenerationChip key={chip}>{chip}</Practice.GenerationChip>
        ))}
      </Practice.GenerationChips>
      {customizable && (
        <Practice.GenerationSettingsBody id={bodyId} hidden={!open}>
          <GenerationInstructions model={model} projectId={projectId} open={open} />
        </Practice.GenerationSettingsBody>
      )}
    </Practice.GenerationSettings>
  );
}

function ExamTopicField({ model }: { model: GenerationModel }) {
  const { t } = useI18n();
  const id = useId();

  return (
    <Label htmlFor={id}>
      {t('WrittenExamTopic')}
      <Input
        id={id}
        value={model.exam.topic}
        maxLength={writtenExamTopicLimit}
        placeholder={t('WrittenExamTopicHint')}
        disabled={model.busy}
        onChange={(event) => model.exam.changeTopic(event.target.value)}
      />
    </Label>
  );
}

function GenerationInstructions({
  model,
  projectId,
  open
}: {
  model: GenerationModel;
  projectId?: ProjectId;
  open: boolean;
}) {
  const { t } = useI18n();

  return (
    <>
      {model.isStudyNotes && (
        <Label>
          {t('PracticeStudyNotesCustomTitle')}
          <Input
            value={model.studyNotes.title}
            placeholder={t('PracticeStudyNotesTitle')}
            maxLength={200}
            disabled={model.busy}
            onChange={(event) => model.studyNotes.setTitle(event.target.value)}
          />
        </Label>
      )}
      <DictationSubmissionScope value={model.submission.scope}>
        <DictationTextarea
          targetKey={`${projectId}:${model.kind}`}
          toolbarLabel={t('PracticeGeneratePrompt')}
          placeholder={t('PracticeGeneratePromptHint')}
          value={model.instruction}
          maxLength={model.isStudyNotes ? studyNotesInstructionLimit : 100000}
          disabled={model.busy || !open}
          onValueChange={model.setInstruction}
        />
      </DictationSubmissionScope>
      {!model.isStudyNotes && (
        <Settings.Intro>{t('PracticeGenerateAutomaticTitle')}</Settings.Intro>
      )}
    </>
  );
}

const difficultyChips = {
  easy: 'PracticeChipDifficultyEasy',
  balanced: 'PracticeChipDifficultyBalanced',
  challenging: 'PracticeChipDifficultyChallenging'
} as const;

const practiceCountKeys = {
  fill_blank: 'sentence',
  ordering: 'sequence',
  matching: 'matchingSet',
  true_false: 'statement'
} as const;

function quizChips(
  settings: typeof defaultQuizSettings,
  { t, count }: Pick<ReturnType<typeof useI18n>, 't' | 'count'>
): string[] {
  return [
    count('question', settings.questionCount),
    settings.questionKind === 'all'
      ? t('PracticeChipMixedTypes')
      : t(questionKindLabels[settings.questionKind]),
    t(difficultyChips[settings.difficulty]),
    t(
      settings.feedbackTiming === 'end'
        ? 'PracticeChipFeedbackEnd'
        : 'PracticeChipFeedbackImmediate'
    )
  ];
}

/** Summarize the saved preferences the selected kind will be generated with. */
function useGenerationChips(model: GenerationModel): string[] {
  const { t, count } = useI18n();
  const custom = model.instruction.trim() ? [t('PracticeChipCustomInstructions')] : [];

  if (model.kind === 'exam') return [t('PracticeChipFollowUps'), t('PracticeChipHints')];

  if (model.kind === 'shorts') return [];

  if (model.kind === 'study_notes')
    return custom.length ? custom : [t('PracticeChipAutomaticInstructions')];

  if (model.kind === 'flashcards') return [t('PracticeChipCardCount'), ...custom];

  const settings = model.preferences.data ?? defaultQuizSettings;

  if (model.kind === 'quiz') return [...quizChips(settings, { t, count }), ...custom];

  const practice = practiceGenerationSettings(settings, model.kind);

  return [
    count(practiceCountKeys[model.kind], practice.questionCount),
    t(difficultyChips[practice.difficulty]),
    ...custom
  ];
}

const questionKindLabels = {
  choice: 'QuestionChoice',
  open: 'QuestionOpen',
  fill_blank: 'PracticeFillBlank',
  ordering: 'PracticeOrdering',
  matching: 'PracticeMatching',
  true_false: 'PracticeTrueFalse'
} as const;

/** Says when this device cannot make shorts, or can only make them without a voice. */
function ShortsStatus({ shorts }: { shorts: GenerationModel['shorts'] }) {
  const { t } = useI18n();

  if (!shorts.unavailable && !shorts.silent) return null;

  return (
    <Settings.Feedback role="status">
      {t(shorts.unavailable ? 'ShortsUnavailableBody' : 'ShortsSilent')}
    </Settings.Feedback>
  );
}

function GenerationStatus({ model }: { model: GenerationModel }) {
  const { t } = useI18n();

  return (
    <>
      {model.instructionTooLong && (
        <Settings.Feedback role="status">
          {t('PracticeStudyNotesInstructionLimit')}
        </Settings.Feedback>
      )}
      {model.inputs.length > maximumSources && (
        <Settings.Feedback role="status">{t('PracticeGenerateLimit')}</Settings.Feedback>
      )}
      {model.isExam && model.exam.data?.kind === 'unavailable' && (
        <Settings.Feedback role="status">{t('WrittenExamUnsupported')}</Settings.Feedback>
      )}
      {model.isShorts && <ShortsStatus shorts={model.shorts} />}
      {hasGenerationError(model) && <GenerationFailure model={model} />}
    </>
  );
}

function GenerationFailure({ model }: { model: GenerationModel }) {
  const { t } = useI18n();

  return (
    <ErrorState
      layout="inline"
      title={t(generationErrorLabel(model))}
      action={
        <RetryButton
          variant="outline"
          size="sm"
          disabled={model.submission.blocked && !model.preferences.failed}
          onClick={() => {
            if (model.preferences.failed) void model.preferences.refetch();
            else model.create();
          }}
          label={t('Retry')}
        />
      }
    />
  );
}

function generationErrorLabel(model: GenerationModel) {
  if (model.isExam) return 'WrittenExamStartError';

  if (model.isShorts) return 'ShortsStartError';

  if (!model.isStudyNotes) return 'QuizGenerateError';

  return toStudyError(model.studyNotes.error).kind === 'not_enough'
    ? 'PracticeStudyNotesEvidenceLimit'
    : 'PracticeStudyNotesFailed';
}

function hasGenerationError(model: GenerationModel) {
  if (model.isExam) return model.exam.isError;

  if (model.isShorts) return model.shorts.isError;

  if (model.isStudyNotes) return model.studyNotes.isError;

  return model.preferences.failed || model.start.isError;
}

function GenerationAction({ model }: { model: GenerationModel }) {
  const { t } = useI18n();
  const label = t(model.isExam ? 'WrittenExamStart' : 'PracticeGenerateStart');

  return (
    <AiButton
      tier="medium"
      provider={model.isExam ? 'chatgpt' : undefined}
      label={label}
      workingLabel={t(model.isExam ? 'WrittenExamStarting' : 'QuizGenerating')}
      pending={model.busy}
      disabled={!model.canStart || model.submission.blocked}
      onClick={model.create}
    >
      {model.isExam && model.busy ? t('WrittenExamStarting') : label}
    </AiButton>
  );
}

function useGenerationPages(projectId?: ProjectId) {
  const { query, navigation: pagination } = usePageBrowse(projectId);
  const pages = { ...query, pagination };
  const [selection, setSelection] = useState<{
    excluded: ReadonlySet<PageVersionId>;
    additional: ContentInput[];
  }>(() => ({ excluded: new Set(), additional: [] }));
  const available = (pages.data?.items ?? []).flatMap((page) =>
    page.headVersionId === null ? [] : [page.headVersionId]
  );
  const inputsFor = (current: typeof selection): ContentInput[] => [
    ...available
      .filter((id) => !current.excluded.has(id))
      .map((versionId) => ({ kind: 'page' as const, versionId })),
    ...current.additional
  ];
  const setInputs = (update: SetStateAction<ContentInput[]>) =>
    setSelection((current) => {
      const next = typeof update === 'function' ? update(inputsFor(current)) : update;
      const selected = new Set(
        next.flatMap((input) => (input.kind === 'page' ? [input.versionId] : []))
      );

      const excluded = new Set(current.excluded);

      for (const id of available) {
        if (selected.has(id)) excluded.delete(id);
        else excluded.add(id);
      }

      return {
        excluded,
        additional: next.filter((input) => input.kind !== 'page')
      };
    });

  return { pages, inputs: inputsFor(selection), setInputs };
}
