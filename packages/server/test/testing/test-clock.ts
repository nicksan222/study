import { Clock } from '../../src/core/clock/clock.service.ts';

type Timer = { readonly due: number; readonly task: () => void };

/** A clock that only moves when a test moves it; timers due by then run in order. */
export class TestClock extends Clock {
  private timers: Timer[] = [];

  constructor(private millis = 0) {
    super();
  }

  override now(): number {
    return this.millis;
  }

  override after(delayMs: number, task: () => void): () => void {
    const timer = { due: this.millis + delayMs, task };

    this.timers.push(timer);

    return () => {
      this.timers = this.timers.filter((pending) => pending !== timer);
    };
  }

  set(millis: number): void {
    this.millis = millis;

    for (;;) {
      const [next] = this.timers
        .filter((timer) => timer.due <= millis)
        .sort((a, b) => a.due - b.due);

      if (!next) return;

      this.timers = this.timers.filter((pending) => pending !== next);
      next.task();
    }
  }

  adjust(millis: number): void {
    this.set(this.millis + millis);
  }
}
