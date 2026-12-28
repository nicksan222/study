import { isFailure, StudyError } from '#api/errors';

import { ComputeTimer } from './compute-timer.ts';
import type {
  SandboxCommand,
  SandboxError,
  SandboxEvent,
  SandboxLimits
} from './sandbox.protocol.ts';

/** Loading the interpreter is not the code's fault, so it has its own limit. */
const startupMs = 20_000;

/** The interpreter stops itself at its limit; this extra time passes only if it cannot. */
const graceMs = 1_000;

export interface SandboxProgram {
  /** The body of an async function in plain JavaScript; its `return` value is the result. */
  readonly code: string;
  /** Dotted names the code may call, such as `study.pages.list`. */
  readonly functions: readonly string[];
  /** Answers one call with JSON text. A `StudyError` it throws is thrown to the code. */
  readonly call: (path: string, json: string) => Promise<string>;
}

export type SandboxOutcome =
  | { readonly status: 'done'; readonly json: string; readonly logs: string }
  | { readonly status: 'failed'; readonly error: SandboxError; readonly logs: string };

/** One program running in its own worker. */
export class SandboxSession {
  private readonly outcome = Promise.withResolvers<SandboxOutcome>();
  private readonly startupTimer = new ComputeTimer(startupMs, () => this.failToStart());
  private readonly computeTimer: ComputeTimer;
  private readonly worker: Worker;
  private answersSent = 0;

  constructor(
    private readonly program: SandboxProgram,
    private readonly limits: SandboxLimits
  ) {
    this.computeTimer = new ComputeTimer(limits.computeMs + graceMs, () => this.runOutOfTime());
    this.worker = new Worker(new URL('./sandbox.worker.ts', import.meta.url), {
      type: 'module',
      name: 'study-sandbox'
    });
    this.worker.addEventListener('message', ({ data }) => this.receive(data));
    this.worker.addEventListener('error', (event) => this.crash(event));
    this.startupTimer.start();
  }

  finished(): Promise<SandboxOutcome> {
    return this.outcome.promise;
  }

  cancel(reason: unknown) {
    this.outcome.reject(reason);
  }

  /** Ends the worker at once, whatever its code is doing. */
  [Symbol.dispose]() {
    this.startupTimer.pause();
    this.computeTimer.pause();
    this.worker.terminate();
  }

  private receive(event: SandboxEvent) {
    switch (event.type) {
      case 'ready':
        return this.runProgram();
      case 'call':
        return void this.answer(event.id, event.path, event.json);
      case 'waiting':
        return this.pauseUnlessAnswered(event.answersReceived);
      case 'done':
        return this.outcome.resolve({ status: 'done', json: event.json, logs: event.logs });
      case 'error':
        return this.outcome.resolve({ status: 'failed', error: event.error, logs: event.logs });
    }
  }

  private runProgram() {
    const { code, functions } = this.program;

    this.startupTimer.pause();
    this.computeTimer.start();
    this.send({ type: 'run', code, functions, limits: this.limits });
  }

  private async answer(id: number, path: string, json: string) {
    try {
      this.sendAnswer({ type: 'result', id, json: await this.program.call(path, json) });
    } catch (error) {
      if (!isFailure(error)) return this.outcome.reject(error);

      this.sendAnswer({ type: 'failure', id, kind: error.kind, message: error.message });
    }
  }

  private sendAnswer(answer: SandboxCommand) {
    this.answersSent++;
    this.computeTimer.start();
    this.send(answer);
  }

  /** An answer still on its way to the worker will set the code computing again. */
  private pauseUnlessAnswered(answersReceived: number) {
    if (answersReceived === this.answersSent) this.computeTimer.pause();
  }

  private send(command: SandboxCommand) {
    this.worker.postMessage(command);
  }

  private failToStart() {
    this.outcome.reject(new StudyError('internal', 'The code sandbox did not start'));
  }

  private runOutOfTime() {
    this.outcome.resolve({
      status: 'failed',
      error: { name: 'TimeoutError', message: 'The code computed for too long.', stack: '' },
      logs: ''
    });
  }

  private crash(event: ErrorEvent) {
    event.preventDefault();
    this.outcome.reject(
      new StudyError('internal', 'The code sandbox stopped unexpectedly', {
        cause: event.error ?? event.message
      })
    );
  }
}
