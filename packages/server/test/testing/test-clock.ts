import { Clock } from '../../src/core/clock/clock.service.ts';

/** A clock that only moves when a test moves it. */
export class TestClock extends Clock {
  constructor(private millis = 0) {
    super();
  }

  override now(): number {
    return this.millis;
  }

  set(millis: number): void {
    this.millis = millis;
  }

  adjust(millis: number): void {
    this.millis += millis;
  }
}
