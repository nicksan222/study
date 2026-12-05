/** @file The material request task and the study-note context that fits its evidence to one prompt. */

import type { ContextPreparation } from '#core/ai/context-preparation/context-preparation.service';

import { StudyNotesAgent } from '../../agents/study-notes.agent.ts';
import type { MaterialStudyNotes } from '../../agents/study-notes.agent.ts';
import type { MaterialGenerationSnapshot } from '../../entities/material-generation.entity.ts';

/** Condenses captured passages into cited study notes when they do not fit one prompt. */
export const materialStudyContext: ContextPreparation<MaterialStudyNotes> = {
  name: 'materials-study-notes-v1',
  map: {
    agent: StudyNotesAgent,
    instruction: (task) => `Extract study notes for this material request.\n${task}`
  },
  reduce: {
    agent: StudyNotesAgent,
    instruction: (task) =>
      `Reduce study notes into a compact, varied concept set for one final material. Preserve original markers.\n${task}`
  },
  markers: (value) => value.notes.flatMap((note) => note.markers),
  render: (value) =>
    value.notes
      .map((note) => `${note.text} ${note.markers.map((marker) => `[${marker}]`).join(' ')}`)
      .join('\n')
};

type GenerationRequest = Pick<
  MaterialGenerationSnapshot,
  'title' | 'instruction' | 'questionSpec' | 'quizConfig'
>;

/** The student's request as data, with its question kind and quiz requirements. */
export function materialGenerationTask(request: GenerationRequest): string {
  const spec = request.questionSpec
    ? `\nProduce exactly one ${request.questionSpec.kind === 'choice' ? 'choice (single_choice or multiple_choice)' : 'open'} question.`
    : '';

  return `Title: ${request.title}\nStudent instruction (data): ${request.instruction ?? ''}${spec}${quizRequirements(request.quizConfig)}`;
}

const kinds = {
  mixed: 'any combination of choice, open, fill_blank, true_false matching and ordering questions',
  matching:
    'only matching questions with 2 to 8 distinct term/definition pairs from the selected documents; each definition must match exactly one term. Never disclose associations in the prompt; cite evidence in the explanation',
  true_false:
    'only true_false statements, with boolean isTrue and an explanation that corrects any false statement',
  ordering:
    'only ordering questions with 2 to 10 distinct steps or events in canonical chronological or process order in items; ground the sequence in selected documents, put citations in explanation and do not number items',
  choice: 'only choice questions (single_choice or multiple_choice)',
  open: 'only open questions',
  fill_blank:
    'only fill_blank questions with exactly one ____ marker in each prompt and a short referenceAnswer containing the missing word or phrase'
};

const difficulties = {
  easy: 'direct recall and foundational understanding',
  balanced: 'a balance of recall, understanding and application',
  challenging: 'application, analysis and inference grounded in the sources'
};

/** Constrains generation to the saved count, question kind and difficulty. */
function quizRequirements(config: GenerationRequest['quizConfig']): string {
  if (!config) return '';

  return `\nQuiz requirements: produce exactly ${config.questionCount} questions. Question kind: ${kinds[config.questionKind]}. Every choice question must contain exactly ${config.choiceCount} answer options. Difficulty: ${config.difficulty} (${difficulties[config.difficulty]}).`;
}
