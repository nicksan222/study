import type {
  Block,
  Document,
  ErrorKind,
  MaterialContentInput,
  projectIconColors
} from '@study/server/api';
import type { Scene, SequenceName, ShortLanguage, ShortStyle } from '@study/server/testing/seed';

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

type ShortScriptFixture = {
  readonly title: string;
  readonly scenes: readonly Scene[];
  /** Why no video could be made from it. */
  readonly failed?: ErrorKind;
};

/** One request for shorts and the scripts written for it. */
export type ShortFixture = {
  /** Names the video files. */
  readonly slug: string;
  readonly topic: string;
  readonly style: ShortStyle;
  readonly sequence?: SequenceName;
  readonly language: ShortLanguage;
  readonly daysAgo: number;
  /** The files its scenes show, in the order they number them. */
  readonly pictures?: readonly URL[];
  readonly silent?: boolean;
  /** How many of its shorts were watched, counted in the order they play. */
  readonly watched?: number;
  /** Why no scripts could be written. */
  readonly failed?: ErrorKind;
  readonly scripts: readonly ShortScriptFixture[];
};

export type SeedSummary = {
  projects: number;
  notes: number;
  sources: number;
  pages: number;
  materials: number;
  shorts: number;
};
