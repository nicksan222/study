/** @file Builds browser fixture data through real application services and actual agent definitions. */

import { contentInputKey, contentInputSchema, materialContentInputSchema } from '@study/contracts';
import type {
  AppSettings,
  MaterialContentInput,
  MaterialGenerationHistory,
  MaterialGenerationInput,
  MaterialNoveltyReview,
  MaterialVersionDetailDto,
  MaterialVersionId,
  NoteId,
  ProjectId,
  QuizSettings,
  TransformSnapshot,
  UsageRecord
} from '@study/contracts';
import { plainBlock } from '@study/contracts';
import type { TestApp } from '@study/server/testing';
import type { createAiMock } from '@study/testing';

import { AuthRepository } from '../../../../server/src/auth/auth.repository.ts';
import type { AgentOutput } from '../../../../server/src/core/ai/agent.base.ts';
import { planSourcePassages } from '../../../../server/src/core/ai/context-preparation/planner.ts';
import { DatabaseService } from '../../../../server/src/core/database/database.service.ts';
import { UsageRepository } from '../../../../server/src/core/observability/usage.repository.ts';
import { FlashcardsAgent } from '../../../../server/src/materials/agents/flashcards.agent.ts';
import { GenerationPlanAgent } from '../../../../server/src/materials/agents/generation-plan.agent.ts';
import { NoveltyReviewAgent } from '../../../../server/src/materials/agents/novelty-review.agent.ts';
import { QuizTitledAgent } from '../../../../server/src/materials/agents/quiz-titled.agent.ts';
import { StudyNotesAgent } from '../../../../server/src/materials/agents/study-notes.agent.ts';
import { WrittenExamAgent } from '../../../../server/src/materials/agents/written-exam.agent.ts';
import {
  duplicateMaterialItems,
  materialGenerationPrompt,
  materialNoveltyItems,
  materialRepairFeedback
} from '../../../../server/src/materials/decoders/generation-novelty.decoder.ts';
import { MaterialsService } from '../../../../server/src/materials/materials.service.ts';
import { materialStudyContext } from '../../../../server/src/materials/workflows/support/material-generation-prompt.ts';
import { QuestionClassificationAgent } from '../../../../server/src/notes/agents/question-classification.agent.ts';
import { SectionTitleAgent } from '../../../../server/src/notes/agents/section-title.agent.ts';
import { NotePagesService } from '../../../../server/src/notes/note-pages.service.ts';
import { NotesService } from '../../../../server/src/notes/notes.service.ts';
import { PageTransformAgent } from '../../../../server/src/pages/agents/page-transform.agent.ts';
import { pageTransformPrompt } from '../../../../server/src/pages/decoders/page-transform-prompt.decoder.ts';
import { PagesService } from '../../../../server/src/pages/pages.service.ts';
import { ProjectsService } from '../../../../server/src/projects/projects.service.ts';
import { SettingsService } from '../../../../server/src/settings/settings.service.ts';
import { WorkflowsService } from '../../../../server/src/workflows/workflows.service.ts';

type AiMock = ReturnType<typeof createAiMock>;

type MaterialAgent = FlashcardsAgent | QuizTitledAgent;

const lecture =
  'Mitosis preserves chromosome number and produces two daughter cells. Chromosomes carry genetic information. DNA is copied before cell division.';

const generationTestPlan = { focus: ['Explore fresh supported learning concepts'] };

const emptyGenerationHistory: MaterialGenerationHistory = { items: [], limited: false };

function generationTestHistory(...versions: MaterialVersionDetailDto[]): MaterialGenerationHistory {
  return {
    items: versions.flatMap((version) =>
      materialNoveltyItems(version.content).map((item) => ({ ...item, versionId: version.id }))
    ),
    limited: false
  };
}

function candidateOf(output: AgentOutput<MaterialAgent>): MaterialContentInput {
  return materialContentInputSchema.parse('content' in output ? output.content : output);
}

/** Only credentials are synthetic; every notebook operation uses application services. */
function connectStudyAccount(app: TestApp) {
  app.get(DatabaseService).transaction(['auth'], (tx) =>
    app.get(AuthRepository).saveAccount(tx, {
      subject: 'e2e-student',
      clientId: 'e2e',
      refreshToken: 'e2e',
      sharing: true
    })
  );
}

/** A named notebook, so unrelated automatic notebook naming never runs. */
function studyNotebook(app: TestApp, title: string) {
  const project = app.get(ProjectsService).create({ name: 'Cell biology' });
  const notes = app.get(NotesService);
  const note = notes.createUntitledNote({ project: project.id });

  notes.rename({ id: note.id, title });

  return { note, project };
}

function createNoteWorkspace(app: TestApp, ai: AiMock) {
  return {
    connect: () => connectStudyAccount(app),
    connectAccount: () => connectStudyAccount(app),
    seed: async () => {
      connectStudyAccount(app);

      return studyNotebook(app, 'Cell division research dump');
    },
    capture: (text: string, title: string) => {
      const classification = ai.next(app.get(QuestionClassificationAgent), {
        input: { text: text.trim() },
        output: { kind: 'note' }
      });
      const naming = ai.next(app.get(SectionTitleAgent), {
        input: { prompt: JSON.stringify({ text: text.trim() }) },
        output: title,
        hold: true
      });

      return { classification, naming };
    },
    studyNotes: async (
      noteId: NoteId,
      projectId: ProjectId,
      title: string,
      instruction: string
    ) => {
      const key = crypto.randomUUID();
      const note = app.get(NotesService).captureStudyEvidence({ noteId, projectId });
      const request: TransformSnapshot = {
        id: 'expected-transform',
        eventId: 'expected-transform',
        contextRequestId: key,
        noteId: null,
        title,
        operations: ['summarize', 'structure'],
        instruction,
        cancelled: false,
        errorKind: null,
        resultVersionId: null,
        report: null,
        studyNotes: {
          key,
          projectId,
          title,
          instruction,
          language: 'english',
          inputs: [note]
        }
      };
      const notePages = app.get(NotePagesService);
      const context = app
        .get(DatabaseService)
        .read((tx) => notePages['studyNotesContextIn'](tx, request));
      const agent = app.get(PageTransformAgent);
      const input = { prompt: pageTransformPrompt(request, context).prompt };

      return {
        next: (output: AgentOutput<PageTransformAgent>) =>
          ai.next(agent, { input, output, hold: true }),
        fail: (error: Error) => ai.failNext(agent, { input, error, hold: true })
      };
    }
  };
}

/** Fixture data follows real services; only account credentials and model outcomes are synthetic. */
async function studyMaterialFixture(app: TestApp, ai: AiMock, text = lecture) {
  connectStudyAccount(app);

  const classification = ai.next(app.get(QuestionClassificationAgent), {
    input: { text: text.trim() },
    output: { kind: 'note' }
  });
  const sectionTitle = ai.next(app.get(SectionTitleAgent), {
    input: { prompt: JSON.stringify({ text: text.trim() }) },
    output: 'Cell division overview'
  });
  const { project, note } = studyNotebook(app, 'Cell division lecture');
  const message = app.get(NotesService).postMessage({ noteId: note.id, text });

  if (!message.activeVersionId) throw new Error('Fixture note has no saved version');

  const page = app.get(PagesService).create({
    createKey: crypto.randomUUID(),
    projectId: project.id,
    noteId: note.id,
    title: 'Cell division study notes',
    inputs: [{ kind: 'message', versionId: message.activeVersionId }],
    citations: [],
    document: {
      blocks: [plainBlock('paragraph', text, { type: 'authored' })],
      meta: {
        extractor: null,
        extractorVersion: 1,
        provider: null,
        durationMs: null,
        pageCount: null,
        refiners: [],
        waitingFor: [],
        corrected: false,
        omissions: []
      }
    }
  });

  if (!page.version) throw new Error('Fixture page has no saved version');

  await Promise.all([classification.called, sectionTitle.called]);

  return {
    project,
    note,
    page: { ...page, version: page.version },
    input: { kind: 'page' as const, versionId: page.version.id }
  };
}

type StudyFixture = Awaited<ReturnType<typeof studyMaterialFixture>>;

/** Browser journeys share real feature operations and actual agent contracts. */
export function createStudyMaterials(app: TestApp, ai: AiMock) {
  const materials = app.get(MaterialsService);
  const settings = app.get(SettingsService);
  const planner = app.get(GenerationPlanAgent);
  const reviewer = app.get(NoveltyReviewAgent);
  let sequence = 0;

  function expectPlan(target: MaterialAgent, task: string, history: MaterialGenerationHistory) {
    const kind =
      target.id === 'materials.quiz-titled' || target.id === 'materials.quiz'
        ? 'quiz'
        : 'flashcards';

    ai.next(planner, { input: { kind, request: task, history }, output: generationTestPlan });

    return { prompt: materialGenerationPrompt(task, generationTestPlan, history) };
  }

  /** Each expectation names a real stage; cancellation does not leave an expected review behind. */
  function generate<A extends MaterialAgent>(
    target: A,
    options: { input: { prompt: string }; output: AgentOutput<A>; hold?: boolean },
    history = emptyGenerationHistory
  ) {
    const input = expectPlan(target, options.input.prompt, history);
    const expected = ai.next<MaterialAgent>(target, { ...options, input });
    const output = options.output as AgentOutput<MaterialAgent>;
    const review = () =>
      ai.next(reviewer, {
        input: { history, candidate: 'content' in output ? output.content : output },
        output: { duplicates: [] }
      });

    if (!options.hold) review();

    return {
      ...expected,
      release(complete = true) {
        if (options.hold && complete) review();

        expected.release();
      }
    };
  }

  function failGeneration(
    target: MaterialAgent,
    options: { input: { prompt: string }; error: Error; hold?: boolean },
    history = emptyGenerationHistory
  ) {
    return ai.failNext(target, {
      ...options,
      input: expectPlan(target, options.input.prompt, history)
    });
  }

  /** Controlled replies for visible review and repair paths; all services remain real. */
  function novelty<A extends MaterialAgent>(
    target: A,
    options: {
      input: { prompt: string };
      output: AgentOutput<A>;
      review: MaterialNoveltyReview;
      repair?: AgentOutput<A>;
      finalReview?: MaterialNoveltyReview;
    },
    history: MaterialGenerationHistory
  ) {
    const task = expectPlan(target, options.input.prompt, history);

    ai.next<MaterialAgent>(target, { input: task, output: options.output });
    const candidate = candidateOf(options.output);
    const firstReview = ai.next(reviewer, {
      input: { history, candidate },
      output: options.review,
      hold: true
    });

    if (!options.repair) return { firstReview };

    const feedback = materialRepairFeedback(
      candidate,
      duplicateMaterialItems(candidate, history.items),
      options.review
    );
    const repair = ai.next<MaterialAgent>(target, {
      input: {
        prompt: materialGenerationPrompt(
          options.input.prompt,
          generationTestPlan,
          history,
          feedback
        )
      },
      output: options.repair,
      hold: true
    });
    const secondReview = ai.next(reviewer, {
      input: { history, candidate: candidateOf(options.repair) },
      output: options.finalReview ?? { duplicates: [] },
      hold: true
    });

    return { firstReview, repair, secondReview };
  }

  /**
   * Production mints a random request id, which the run inspector renders, so fixtures key each
   * request with a sequential id to keep captured inputs and results identical between runs.
   */
  function request(input: MaterialGenerationInput) {
    sequence += 1;
    const requestId = `00000000-0000-4000-8000-${sequence.toString(16).padStart(12, '0')}`;

    return materials.requestMaterialGenerationAttemptOnce({
      requestId,
      generationEventId: requestId,
      request: input
    });
  }

  function contextInputs(
    fixture: StudyFixture,
    title: string,
    stage: 'plan' | 'candidate' = 'plan'
  ) {
    const plan = planSourcePassages({
      selection: { mode: 'complete' },
      referenceSchema: contentInputSchema,
      documents: [
        {
          key: contentInputKey(fixture.input),
          reference: fixture.input,
          name: fixture.page.title,
          document: fixture.page.version.document
        }
      ]
    });
    const task = `Title: ${title}\nStudent instruction (data): `;
    const prompt =
      stage === 'plan'
        ? planner.prompt({ kind: 'flashcards', request: task, history: emptyGenerationHistory })
        : materialGenerationPrompt(task, generationTestPlan, emptyGenerationHistory);

    const maps = plan.pieces.map((piece, index) => {
      const passage = index === 0 ? piece.passages[0]! : piece.passages.at(-1)!;

      return {
        input: {
          prompt: `${materialStudyContext.map.instruction(prompt)}\nOriginal passages (data):\n${piece.passages.map((entry) => `[${entry.marker}] ${entry.name}\n${entry.text}`).join('\n\n')}`
        },
        output: { notes: [{ text: passage.text.slice(0, 300), markers: [passage.marker] }] }
      };
    });

    if (maps.length !== 2) throw new Error('This fixture requires two source sections');

    return {
      maps,
      reduce: {
        input: {
          prompt: `${materialStudyContext.reduce.instruction(prompt)}\nDerived context (never original quotations):\n${JSON.stringify(maps.map((map) => map.output))}`
        },
        output: { notes: maps.flatMap((map) => map.output.notes) }
      }
    };
  }

  return {
    notes: createNoteWorkspace(app, ai),
    agents: {
      flashcards: app.get(FlashcardsAgent),
      studyNotes: app.get(StudyNotesAgent),
      quiz: app.get(QuizTitledAgent),
      writtenExam: app.get(WrittenExamAgent)
    },
    generate,
    failGeneration,
    history: generationTestHistory,
    novelty,
    active: (projectId: ProjectId) => materials.activeMaterialGenerations({ projectId }),
    quizPreferences: (configuration: QuizSettings) => settings.saveQuizSettings(configuration),
    lecture,
    contextInputs,
    settings: (patch: Partial<AppSettings>) =>
      settings.saveAppSettings({ ...settings.appSettings(), ...patch }),
    /** Provider accounting arrives only from live model calls, so reports need recorded rows. */
    usage: (records: readonly UsageRecord[]) => {
      const usage = app.get(UsageRepository);

      for (const record of records) usage.record(record);
    },
    seed: (text?: string) => studyMaterialFixture(app, ai, text),
    request,
    snapshot: (requestId: string) => materials.materialGeneration({ requestId, verifyOnly: true }),
    executions: (requestId: string) =>
      app.get(WorkflowsService).executions({ correlationId: requestId, limit: 30 }),
    published: (requestId: string) => {
      const { resultVersionId } = materials.materialGeneration({ requestId, verifyOnly: true });

      if (!resultVersionId) throw new Error('Material is not published');

      return materials.version({ id: resultVersionId });
    },
    citations: (id: MaterialVersionId) => materials.citations({ id, limit: 100 })
  };
}
