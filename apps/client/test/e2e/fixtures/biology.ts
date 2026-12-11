import { plainBlock } from '@study/server/api';
import type { CreateMaterialInput, MaterialQuestionInput, ProjectId } from '@study/server/api';

import type { BrowserFixtures } from '../harness/index.ts';

type Rpc = BrowserFixtures['rpc'];

type MaterialInputs = CreateMaterialInput['inputs'];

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
  return rpc.client.pages.create({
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
  });
}

/** The Biology subject of the design boards, with the page its practice draws from. */
export async function biology(rpc: Rpc, { sources = true } = {}) {
  const project = await rpc.client.projects.create({ name: 'Biology' });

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
} satisfies MaterialQuestionInput;

const oxygenQuestion = {
  kind: 'true_false',
  prompt: 'Glycolysis requires oxygen.',
  explanation: 'Glycolysis is anaerobic.',
  isTrue: false
} satisfies MaterialQuestionInput;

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
} satisfies MaterialQuestionInput;

export const traceQuestion = {
  kind: 'open',
  prompt: 'Trace one glucose from the cytoplasm to acetyl-CoA.',
  explanation: 'Glycolysis, then pyruvate oxidation.',
  referenceAnswer:
    'Glucose is split into two pyruvate, which enter the mitochondrion and become acetyl-CoA.'
} satisfies MaterialQuestionInput;

/** The "Glycolysis" quiz; the overview board's second question differs from the session's. */
function glycolysisQuiz(
  rpc: Rpc,
  projectId: ProjectId,
  inputs: MaterialInputs,
  second: 'oxygen' | 'yield'
) {
  return rpc.client.materials.create({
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
  });
}

export const keyConcepts = [
  { front: 'What does mitosis produce?', back: 'Two identical daughter cells.' },
  { front: 'Where does the Krebs cycle take place?', back: 'In the mitochondrial matrix.' },
  { front: 'What does glycolysis produce?', back: 'Two pyruvate, two ATP and two NADH.' }
];

/** The "Key concepts" flashcard deck. */
export function keyConceptsDeck(
  rpc: Rpc,
  projectId: ProjectId,
  inputs: MaterialInputs,
  cards = keyConcepts
) {
  return rpc.client.materials.create({
    projectId,
    title: 'Key concepts',
    inputs,
    content: { kind: 'flashcards', cards }
  });
}

const day = 24 * 60 * 60;

const biologyNotes = [
  ['Membrane transport', 'Passive transport follows the gradient; active transport spends ATP.'],
  ['Enzyme kinetics', 'Km is the substrate level at half of Vmax.'],
  ['Lecture 7: Krebs cycle', 'Acetyl-CoA enters the cycle in the mitochondrial matrix.'],
  ['Cellular respiration', 'Glycolysis splits one glucose into two pyruvate.']
] as const;

const deck = [
  ...keyConcepts,
  ...Array.from({ length: 21 }, (_, index) => ({
    front: `Which step of cell respiration is card ${index + 4} about?`,
    back: `Step ${index + 4} of the pathway.`
  }))
];

/** Creates titled notebook notes in a subject, in order, each optionally backdated by seconds. */
export async function createNotes(
  rpc: Rpc,
  project: ProjectId,
  notes: Iterable<readonly [title: string, text: string, age?: number]>
) {
  const created = [];

  for (const [title, text, age = 0] of notes) {
    const note = await rpc.ago(age, async () => {
      const untitled = await rpc.client.notes.createUntitledNote({
        project,
        initialMessage: { text, notebookBody: true }
      });

      await rpc.client.notes.rename({ id: untitled.id, title });

      return untitled;
    });

    created.push(note);
  }

  return created;
}

/**
 * The Biology practice library the practice boards list: four notes, the "Glycolysis" quiz
 * last finished with two of three right and its open question unanswered, "Cell division study notes" from four days ago and the
 * "Key concepts" deck from a week ago with six cards due.
 */
export async function biologyLibrary(
  rpc: Rpc,
  notes: { connect: () => Promise<void> },
  { second = 'oxygen' }: { second?: 'oxygen' | 'yield' } = {}
) {
  await notes.connect();
  const project = await rpc.client.projects.create({ name: 'Biology' });
  const created = await createNotes(rpc, project.id, biologyNotes);

  const respiration = created.at(-1)!;
  const inputs = [
    await rpc.client.notes.captureStudyEvidence({ noteId: respiration.id, projectId: project.id })
  ] satisfies MaterialInputs;
  const concepts = await rpc.ago(7 * day, () => keyConceptsDeck(rpc, project.id, inputs, deck));

  await rpc.ago(4 * day, () =>
    studyPage(rpc, project.id, 'Cell division study notes', [
      ['heading', 'Interphase'],
      'DNA is copied before the cell divides.',
      ['heading', 'Mitosis'],
      'Chromosomes separate into two identical nuclei.',
      ['heading', 'Cytokinesis'],
      'The cytoplasm divides into two daughter cells.',
      ['heading', 'Checkpoints'],
      'The cell checks its DNA before moving on.'
    ])
  );

  if (concepts.version.content.kind !== 'flashcards') throw new Error('Key concepts is a deck');

  for (const card of concepts.version.content.cards.slice(0, 18)) {
    await rpc.client.learning.reviewCard({
      versionId: concepts.version.id,
      cardId: card.cardId,
      rating: 'easy'
    });
  }

  const quiz = await glycolysisQuiz(rpc, project.id, inputs, second);
  const attempt = await rpc.client.learning.startQuiz({ versionId: quiz.version.id });

  for (const question of attempt.questions) {
    // An open answer would start an unplanned AI grading run.
    if (question.kind === 'open') continue;

    if (!('choices' in question)) throw new Error('The Glycolysis quiz has choice questions');

    const correct = question.choices.find((choice) =>
      ['In the cytoplasm', 'false', '2 ATP'].includes(choice.text)
    );

    await rpc.client.learning.answerQuestion({
      attemptId: attempt.id,
      questionId: question.id,
      answer: { type: 'choice', choiceIds: [correct!.id] }
    });
  }

  await rpc.client.learning.finishQuiz({ attemptId: attempt.id });

  return { project, inputs, quiz, concepts, notes: created };
}
