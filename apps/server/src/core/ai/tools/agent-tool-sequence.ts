import { StudyError } from '../../../api/errors.ts';
import type { Clock } from '../../clock/clock.service.ts';

interface ToolResult {
  readonly startedAtMs: bigint;
  readonly finishedAtMs: bigint;
  readonly failure?: StudyError;
}

/** Runs one model's tool calls in order and measures time spent executing each call. */
export class AgentToolSequence {
  private tail: Promise<unknown> = Promise.resolve();
  private readonly results = new Map<string, ToolResult>();
  failure?: StudyError;

  constructor(private readonly clock: Clock) {}

  read(id: string): ToolResult | undefined {
    return this.results.get(id);
  }

  run<T>(id: string, operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
    const queued = this.tail.then(() => this.execute(id, operation, signal));

    this.tail = queued;

    return queued;
  }

  private async execute<T>(id: string, operation: () => Promise<T>, signal: AbortSignal) {
    signal.throwIfAborted();
    const startedAtMs = BigInt(this.clock.now());
    let failure: StudyError | undefined;

    try {
      return await operation();
    } catch (error) {
      failure =
        error instanceof StudyError
          ? error
          : new StudyError('internal', 'Agent tool failed', { cause: error });
      this.failure = failure;

      throw failure;
    } finally {
      this.results.set(id, { startedAtMs, finishedAtMs: BigInt(this.clock.now()), failure });
    }
  }
}
