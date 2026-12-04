import { Injectable } from '@nestjs/common';

/** Wall-clock readings; tests replace this provider to control timestamps. */
@Injectable()
export class Clock {
  now(): number {
    return Date.now();
  }

  /** SQLite timestamps are integer Unix seconds. */
  unixSeconds(): bigint {
    return BigInt(Math.floor(this.now() / 1000));
  }
}
