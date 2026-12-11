import { Injectable } from '@nestjs/common';

import { newMemory, reviewMemory } from './fsrs.ts';
import type { Memory, Rating } from './fsrs.ts';

export type { Memory, Rating } from './fsrs.ts';

/** Spaced-repetition memory for rated cards, scheduled with FSRS. Times are Unix seconds. */
@Injectable()
export class ReviewSchedulerService {
  /** The memory of a card that has never been reviewed. */
  first(now: bigint): Memory {
    return newMemory(now);
  }

  /** The memory after reviewing a card with `rating` at `now`. */
  review(memory: Memory, rating: Rating, now: bigint): Memory {
    return reviewMemory(memory, rating, now);
  }
}
