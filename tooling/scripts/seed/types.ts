import type { MaterialContentInput } from '@study/server/api';
import type { projectIconColors } from '@study/server/api';
import type { Block, Document } from '@study/server/api';

/** Fixture content uses application contracts; creators allocate all durable identities. */
export type SourceFixture = {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly document: Document | null;
};

export type PageFixture = {
  readonly title: string;
  readonly description?: string;
  readonly blocks: readonly Block[];
};

export type MaterialFixture = {
  readonly title: string;
  readonly content: MaterialContentInput;
};

export type Exchange = readonly [question: string, answer: string];

/** One sitting with a deck: ratings follow card order, and later cards may be left for next time. */
export type ReviewSession = {
  readonly daysAgo: number;
  readonly ratings: readonly ('again' | 'hard' | 'good' | 'easy')[];
};

/** `correct` gives the canonical answer; the other forms record what the student chose or wrote. */
export type AttemptAnswer =
  | 'correct'
  | { readonly chose: readonly string[] }
  | { readonly wrote: string; readonly score: number; readonly feedback: string };

export type QuizAttempt = {
  readonly daysAgo: number;
  readonly minutes: number;
  readonly answers: readonly AttemptAnswer[];
};

export type ProjectFixture = {
  readonly name: string;
  readonly color: (typeof projectIconColors)[number];
  readonly examInDays: number;
};

export type SeedSummary = {
  projects: number;
  notes: number;
  sources: number;
  pages: number;
  materials: number;
};
