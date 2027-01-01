import { materialContentInputSchema } from '@study/server/api';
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
  UsageRecord
} from '@study/server/api';
import type { createAiMock } from '@study/server/testing/ai-mock';
import {
  agents,
  duplicateMaterialItems,
  emptyGenerationHistory,
  generationTestPlan,
  materialGenerationPrompt,
  materialNoveltyItems,
  materialRepairFeedback,
  planTask,
  scriptTask
} from '@study/server/testing/control';
import type { ControlClient } from '@study/server/testing/control';
import type { z } from 'zod';

type AgentOutput<A extends { output: z.ZodType }> = z.output<A['output']>;

type AiMock = ReturnType<typeof createAiMock>;

type MaterialAgent = typeof agents.flashcards | typeof agents.quiz;

const lecture =
  'Mitosis preserves chromosome number and produces two daughter cells. Chromosomes carry genetic information. DNA is copied before cell division.';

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
function connectStudyAccount(app: ControlClient) {
  return app.account.connect({ subject: 'e2e-student', clientId: 'e2e', refreshToken: 'e2e' });
}

function createNoteWorkspace(app: ControlClient, ai: AiMock) {
  return {
    connect: () => connectStudyAccount(app),
    seed: async () => {
      await connectStudyAccount(app);

      return app.notes.notebook({ title: 'Cell division research dump' });
    },
    capture: (text: string, title: string) => {
      const classification = ai.next(agents.question, {
        input: { text: text.trim() },
        output: { kind: 'note' }
      });
      const naming = ai.next(agents.sectionTitle, {
        input: { prompt: JSON.stringify({ text: text.trim() }) },
        output: title,
        hold: true
      });

      return { classification, naming };
    },
    /** Names a chat, or a note, from its first question and answer; `current` is the name it has. */
    titleFromAnswer: (question: string, answer: string, title: string, current = question) =>
      ai.next(agents.title, {
        input: {
          prompt: JSON.stringify({
            title: current,
            messages: [
              { role: 'user', text: question },
              { role: 'assistant', text: answer }
            ]
          })
        },
        output: title
      }),
    studyNotes: async (
      noteId: NoteId,
      projectId: ProjectId,
      title: string,
      instruction: string
    ) => {
      const input = await app.notes.studyNotesInput({ noteId, projectId, title, instruction });
      const agent = agents.pageTransform;

      return {
        next: (output: AgentOutput<typeof agents.pageTransform>) =>
          ai.next(agent, { input, output, hold: true }),
        fail: (error: Error) => ai.failNext(agent, { input, error, hold: true })
      };
    }
  };
}

/** Fixture data follows real services; only account credentials and model outcomes are synthetic. */
async function studyMaterialFixture(app: ControlClient, ai: AiMock, text = lecture) {
  await connectStudyAccount(app);

  const classification = ai.next(agents.question, {
    input: { text: text.trim() },
    output: { kind: 'note' }
  });
  const sectionTitle = ai.next(agents.sectionTitle, {
    input: { prompt: JSON.stringify({ text: text.trim() }) },
    output: 'Cell division overview'
  });
  const fixture = await app.materials.fixture({ text });

  await Promise.all([classification.called, sectionTitle.called]);

  return fixture;
}

type StudyFixture = Awaited<ReturnType<typeof studyMaterialFixture>>;

/** Browser journeys share real feature operations and actual agent contracts. */
export function createStudyMaterials(app: ControlClient, ai: AiMock) {
  const materials = app.materials;

  const planner = agents.generationPlan;
  const reviewer = agents.noveltyReview;
  let sequence = 0;

  function expectPlan(target: MaterialAgent, task: string, history: MaterialGenerationHistory) {
    const kind = target.id === agents.quiz.id ? 'quiz' : 'flashcards';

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
    {
      retries = 0,
      ...options
    }: { input: { prompt: string }; error: Error; hold?: boolean; retries?: number },
    history = emptyGenerationHistory
  ) {
    const input = expectPlan(target, options.input.prompt, history);
    const first = ai.failNext(target, { ...options, input });

    // The plan is journaled, so a durable retry only asks for the draft again.
    for (let retry = 0; retry < retries; retry += 1)
      ai.failNext(target, { input, error: options.error });

    return first;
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

    return materials.request({ requestId, request: input });
  }

  function contextInputs(
    fixture: StudyFixture,
    title: string,
    stage: 'plan' | 'candidate' = 'plan'
  ) {
    return materials.contextInputs({
      reference: fixture.input,
      name: fixture.page.title,
      document: fixture.page.version.document,
      title,
      stage
    });
  }

  return {
    notes: createNoteWorkspace(app, ai),
    agents: {
      flashcards: agents.flashcards,
      studyNotes: agents.studyNotes,
      quiz: agents.quiz,
      writtenExam: agents.writtenExam,
      shortsPlan: agents.shortsPlan,
      shortScript: agents.shortScript,
      question: agents.question,
      title: agents.title,
      sectionTitle: agents.sectionTitle,
      rewrite: agents.rewrite,
      textConversion: agents.textConversion,
      visionTranscription: agents.visionTranscription
    },
    /** What the shorts agents are asked, in Study's own words. */
    shortTasks: { plan: planTask, script: scriptTask },
    generate,
    failGeneration,
    history: generationTestHistory,
    novelty,
    active: (projectId: ProjectId) => materials.active({ projectId }),
    quizPreferences: (configuration: QuizSettings) => app.settings.quiz(configuration),
    lecture,
    contextInputs,
    settings: (patch: Partial<AppSettings>) => app.settings.app(patch),
    usage: (records: readonly UsageRecord[]) => app.usage.record([...records]),
    seed: (text?: string) => studyMaterialFixture(app, ai, text),
    request,
    snapshot: (requestId: string) => materials.snapshot({ requestId }),
    executions: (requestId: string) => materials.executions({ requestId }),
    published: (requestId: string) => materials.published({ requestId }),
    citations: (id: MaterialVersionId) => materials.citations({ id })
  };
}
