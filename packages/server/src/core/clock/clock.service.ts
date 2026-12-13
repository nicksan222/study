import { Injectable } from '@nestjs/common';

/** Wall-clock readings and timers; tests replace this provider to control time. */
@Injectable()
export class Clock {
  now(): number {
    return Date.now();
  }

  /** SQLite timestamps are integer Unix seconds. */
  unixSeconds(): bigint {
    return BigInt(Math.floor(this.now() / 1000));
  }

  /** Runs `task` once after `delayMs`; the returned function cancels it. */
  after(delayMs: number, task: () => void): () => void {
    const timer = setTimeout(task, delayMs);

    return () => clearTimeout(timer);
  }
}
