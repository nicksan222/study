import { plainBlock } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import type { test } from '@study/testing';

type Rpc = test.browser.Context['rpc'];

type MaterialInputs = Parameters<Rpc['client']['materials.create']>[0]['inputs'];

const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

type Line = string | [Parameters<typeof plainBlock>[0], string];

/** Creates a page of authored blocks in a subject; plain strings are paragraphs. */
export function studyPage(rpc: Rpc, projectId: ProjectId, title: string, lines: Line[]) {
  return rpc.runPromise(
    rpc.client['pages.create']({
      createKey: crypto.randomUUID(),
      projectId,
      title,
      document: {
        blocks: lines.map((line) => {
          const [kind, text] = typeof line === 'string' ? (['paragraph', line] as const) : line;

          return plainBlock(kind, text, { type: 'authored' });
        }),
        meta
      },
      inputs: [],
      citations: []
    })
  );
}

/** The Biology subject of the design boards, with the page its practice draws from. */
export async function biology(rpc: Rpc, { sources = true } = {}) {
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));

  if (!sources) return { project, inputs: [] satisfies MaterialInputs };

  const page = await studyPage(rpc, project.id, 'Cellular respiration', [
    'Glycolysis splits glucose in the cytoplasm.'
  ]);

  return {
    project,
    inputs: [{ kind: 'page', versionId: page.version!.id }] satisfies MaterialInputs
  };
}

const whereQuestion = {
  kind: 'single_choice',
  prompt: 'Where in the cell does glycolysis take place?',
  explanation: 'Glycolysis runs in the cytoplasm.',
  choices: [
    { text: 'In the cytoplasm', isCorrect: true },
    { text: 'In the mitochondrial matrix', isCorrect: false },
    { text: 'In the nucleus', isCorrect: false },
    { text: 'On the inner membrane', isCorrect: false }
  ]
} as const;

const oxygenQuestion = {
  kind: 'true_false',
  prompt: 'Glycolysis requires oxygen.',
  explanation: 'Glycolysis is anaerobic.',
  isTrue: false
} as const;

export const yieldQuestion = {
  kind: 'single_choice',
  prompt: 'What is the net ATP yield of glycolysis for one molecule of glucose?',
  explanation: 'Four ATP are made in the payoff phase, but two were spent in the investment phase.',
  choices: [
    { text: '4 ATP', isCorrect: false },
    { text: '2 ATP', isCorrect: true },
    { text: '36 ATP', isCorrect: false },
    { text: 'No ATP, only NADH', isCorrect: false }
  ]
} as const;

export const traceQuestion = {
  kind: 'open',
  prompt: 'Trace one glucose from the cytoplasm to acetyl-CoA.',
  explanation: 'Glycolysis, then pyruvate oxidation.',
  referenceAnswer:
    'Glucose is split into two pyruvate, which enter the mitochondrion and become acetyl-CoA.'
} as const;

/** The "Glycolysis" quiz; the overview board's second question differs from the session's. */
export function glycolysisQuiz(
  rpc: Rpc,
  projectId: ProjectId,
  inputs: MaterialInputs,
  second: 'oxygen' | 'yield'
) {
  return rpc.runPromise(
    rpc.client['materials.create']({
      projectId,
      title: 'Glycolysis',
      inputs,
      content: {
        kind: 'quiz',
        questions: [
          whereQuestion,
          second === 'oxygen' ? oxygenQuestion : yieldQuestion,
          traceQuestion
        ]
      }
    })
  );
}

export const keyConcepts = [
  { front: 'What does mitosis produce?', back: 'Two identical daughter cells.' },
  { front: 'Where does the Krebs cycle take place?', back: 'In the mitochondrial matrix.' },
  { front: 'What does glycolysis produce?', back: 'Two pyruvate, two ATP and two NADH.' }
];

/** The "Key concepts" flashcard deck. */
export function keyConceptsDeck(rpc: Rpc, projectId: ProjectId, inputs: MaterialInputs) {
  return rpc.runPromise(
    rpc.client['materials.create']({
      projectId,
      title: 'Key concepts',
      inputs,
      content: { kind: 'flashcards', cards: keyConcepts }
    })
  );
}
