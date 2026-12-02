/** @file Maps Study learning ratings and durable memory values to and from the ts-fsrs scheduler. Dates are represented as Unix seconds and invalid times or ratings become typed input errors. */

import { StudyError } from '@study/contracts';
import type { learningRatingSchema } from '@study/contracts';
import { createEmptyCard, fsrs, Rating as FsrsRating } from 'ts-fsrs';
import type { Card as FsrsCard, State } from 'ts-fsrs';

export type Rating = typeof learningRatingSchema.Type;

type MemoryState = 0 | 1 | 2 | 3;

export type Memory = ReturnType<typeof fromCard>;

const scheduler = fsrs({
  enable_fuzz: false,
  learning_steps: ['10m'],
  relearning_steps: ['10m']
});

const grade = {
  again: FsrsRating.Again,
  hard: FsrsRating.Hard,
  good: FsrsRating.Good,
  easy: FsrsRating.Easy
} as const;

function asDate(seconds: bigint): Date {
  const date = new Date(Number(seconds) * 1000);

  if (!Number.isFinite(date.getTime()))
    throw new StudyError('invalid_input', 'invalid review time');

  return date;
}

const unixSeconds = (date: Date) => BigInt(Math.floor(date.getTime() / 1000));

function fromCard(card: FsrsCard) {
  return {
    stability: card.stability,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    lastReview: card.last_review ? unixSeconds(card.last_review) : null,
    due: unixSeconds(card.due),
    state: card.state as MemoryState,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    learningSteps: card.learning_steps
  };
}

function toCard(memory: Memory): FsrsCard {
  return {
    stability: memory.stability,
    difficulty: memory.difficulty,
    reps: memory.reps,
    lapses: memory.lapses,
    last_review: memory.lastReview === null ? undefined : asDate(memory.lastReview),
    due: asDate(memory.due),
    state: memory.state as State,
    elapsed_days: memory.elapsedDays,
    scheduled_days: memory.scheduledDays,
    learning_steps: memory.learningSteps
  };
}

export function newMemory(now: bigint): Memory {
  return fromCard(createEmptyCard(asDate(now)));
}

export function reviewMemory(memory: Memory, rating: Rating, now: bigint): Memory {
  if (!Object.hasOwn(grade, rating)) throw new StudyError('invalid_input', 'invalid review rating');

  return fromCard(scheduler.next(toCard(memory), asDate(now), grade[rating]).card);
}
