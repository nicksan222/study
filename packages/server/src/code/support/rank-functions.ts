import type { StudyFunction } from '../study-functions.service.types.ts';

/** `study.pages.updateMetadata` → `pages`, `update`, `metadata`. */
function wordsOf(text: string): string[] {
  return text
    .replaceAll(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word !== '' && word !== 'study')
    .map((word) => word.replace(/s$/, ''));
}

/** 2 for the same word, 1 when one word starts with the other. */
function closeness(asked: string, word: string): number {
  if (asked === word) return 2;

  return word.startsWith(asked) || (word.length > 3 && asked.startsWith(word)) ? 1 : 0;
}

function score(asked: readonly string[], path: string): number {
  const words = wordsOf(path);

  return asked.reduce(
    (total, word) => total + Math.max(...words.map((candidate) => closeness(word, candidate))),
    0
  );
}

/** Functions sharing words with `query`, best first. */
export function rankFunctions(functions: readonly StudyFunction[], query: string): StudyFunction[] {
  const asked = wordsOf(query);

  return functions
    .map((candidate) => ({ candidate, score: score(asked, candidate.path) }))
    .filter((match) => match.score > 0)
    .sort((left, right) => right.score - left.score || shortest(left, right))
    .map(({ candidate }) => candidate);
}

type Match = { readonly candidate: StudyFunction };

function shortest(left: Match, right: Match): number {
  return left.candidate.path.length - right.candidate.path.length;
}
