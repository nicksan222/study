import type { z } from 'zod';

import { scenePresets } from '../scenes/support/scenes.ts';

/** Something wrong with a script, in words its writer can act on. */
export interface ScriptProblem {
  /** The number of the scene, counted from 1, unless it is about the whole script. */
  readonly scene?: number;
  readonly text: string;
}

/** Enough of a value to recognise it by. */
const LONGEST_QUOTE = 120;

type Issue = z.core.$ZodIssue;

/** What each kind of value is called when it is not the kind that is expected. */
const kinds: Readonly<Record<string, string>> = {
  string: 'a text',
  number: 'a number',
  int: 'a whole number',
  boolean: 'true or false',
  array: 'a list',
  object: 'an object with its own fields'
};

export const problemLines = (problems: readonly ScriptProblem[]) =>
  problems.map(({ scene, text }) => (scene ? `Scene ${scene}: ${text}` : text));

export const unknownScene = (name: unknown) =>
  `${quoted(name ?? '')} is not a scene. Choose one of: ${Object.keys(scenePresets).join(', ')}.`;

/** What is wrong with one value: what was written, and what would be right. */
export function valueProblem(issue: Issue, value: unknown): string {
  if (value === undefined) return 'it is missing. Write it.';

  if (value === '') return 'it is empty. Write it.';

  if (Array.isArray(value) && (issue.code === 'too_big' || issue.code === 'too_small'))
    return `it has ${value.length} entries. Use ${limitOf(issue)}.`;

  return `you wrote ${quoted(value)}${lengthOf(issue, value)}. ${wanted(issue)}`;
}

/** Where a value is, counting list entries from 1 as the scenes are. */
export const placeOf = (path: readonly PropertyKey[]) =>
  path.map((part) => (typeof part === 'number' ? part + 1 : String(part))).join(' ');

/** The value at a place, or nothing when the place does not exist. */
export function valueAt(whole: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce(
    (value, part) => (value as Record<PropertyKey, unknown> | null | undefined)?.[part],
    whole
  );
}

function quoted(value: unknown): string {
  const text = JSON.stringify(value);

  return text.length > LONGEST_QUOTE ? `${text.slice(0, LONGEST_QUOTE)}…` : text;
}

const lengthOf = ({ code }: Issue, value: unknown) =>
  code === 'too_big' && typeof value === 'string'
    ? `, which is ${value.replaceAll(/\s+/gu, ' ').trim().length} characters long`
    : '';

function wanted(issue: Issue): string {
  switch (issue.code) {
    case 'too_big':
      return issue.origin === 'string' ? issue.message : `Use ${limitOf(issue)}.`;
    case 'too_small':
      return `Use ${limitOf(issue)}.`;
    case 'invalid_type':
      return `It has to be ${kinds[issue.expected] ?? issue.expected}.`;
    case 'invalid_value':
      return `Use one of: ${issue.values.join(', ')}.`;
    default:
      return issue.message;
  }
}

const limitOf = (issue: Extract<Issue, { code: 'too_big' | 'too_small' }>) =>
  issue.code === 'too_big' ? `at most ${issue.maximum}` : `at least ${issue.minimum}`;
