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
