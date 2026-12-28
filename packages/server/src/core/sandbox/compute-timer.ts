/** A countdown that can pause. It calls `expired` once the time has run while started. */
export class ComputeTimer {
  private startedAt = 0;
  private timeout: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private remainingMs: number,
    private readonly expired: () => void
  ) {}

  start() {
    if (this.timeout) return;

    this.startedAt = performance.now();
    this.timeout = setTimeout(this.expired, this.remainingMs);
  }

  pause() {
    if (!this.timeout) return;

    clearTimeout(this.timeout);
    this.timeout = undefined;
    this.remainingMs -= performance.now() - this.startedAt;
  }
}
