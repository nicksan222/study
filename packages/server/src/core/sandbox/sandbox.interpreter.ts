import type {
  QuickJSContext,
  QuickJSDeferredPromise,
  QuickJSHandle
} from 'quickjs-emscripten-core';

import { prelude } from './sandbox.prelude.ts';
import type {
  SandboxCommand,
  SandboxError,
  SandboxEvent,
  SandboxLimits
} from './sandbox.protocol.ts';

type RunCommand = Extract<SandboxCommand, { type: 'run' }>;

type Answer = Exclude<SandboxCommand, RunCommand>;

const codeFile = 'code.js';

const stackLines = 5;

/** Runs one program in a QuickJS context, reporting its calls and its end through `send`. */
export class SandboxInterpreter {
  private readonly limits: SandboxLimits;
  private readonly pendingCalls = new Map<number, QuickJSDeferredPromise>();
  private readonly encode: QuickJSHandle;
  private program: QuickJSHandle | undefined;
  private callCount = 0;
  private answersReceived = 0;
  private logs = '';
  private remainingMs: number;
  private deadline = Infinity;

  constructor(
    private readonly vm: QuickJSContext,
    private readonly command: RunCommand,
    private readonly send: (event: SandboxEvent) => void
  ) {
    this.limits = command.limits;
    this.remainingMs = command.limits.computeMs;
    vm.runtime.setMemoryLimit(this.limits.memoryBytes);
    vm.runtime.setMaxStackSize(this.limits.stackBytes);
    vm.runtime.setInterruptHandler(() => performance.now() > this.deadline);
    this.encode = this.installPrelude(command.functions);
  }

  start() {
    // The wrapper stays on the first line, so reported line numbers match the submitted code.
    const wrapped = `(async () => {${this.command.code}\n})()`;
    const started = this.compute(() => this.vm.evalCode(wrapped, codeFile));

    if (started.error) return this.fail(started.error);

    this.program = started.value;
    this.advance();
  }

  answer(answer: Answer) {
    const call = this.pendingCalls.get(answer.id);

    if (!call) return;

    this.pendingCalls.delete(answer.id);
    this.answersReceived++;

    if (answer.type === 'result') call.resolve(this.vm.newString(answer.json));
    else call.reject(this.callError(answer.kind, answer.message));

    this.advance();
  }

  /** Lets the program continue as far as it can, then reports where it stands. */
  private advance() {
    const jobs = this.compute(() => this.vm.runtime.executePendingJobs());

    if (jobs.error) return this.fail(jobs.error);

    const state = this.vm.getPromiseState(this.program!);

    if (state.type === 'fulfilled') return this.finish(state.value);

    if (state.type === 'rejected') return this.fail(state.error);

    if (this.pendingCalls.size === 0) return this.reportStuck();

    this.send({ type: 'waiting', answersReceived: this.answersReceived });
  }

  private finish(value: QuickJSHandle) {
    const encoded = this.compute(() => this.vm.callFunction(this.encode, this.vm.undefined, value));

    if (encoded.error) return this.fail(encoded.error);

    this.send({ type: 'done', json: this.vm.getString(encoded.value), logs: this.logs });
  }

  private fail(thrown: QuickJSHandle) {
    const error =
      this.remainingMs > 0
        ? describeError(this.vm.dump(thrown))
        : { name: 'TimeoutError', message: 'The code computed for too long.', stack: '' };

    this.send({ type: 'error', error, logs: this.logs });
  }

  private reportStuck() {
    const message = 'The code waits for something that never happens.';

    this.send({ type: 'error', error: { name: 'Error', message, stack: '' }, logs: this.logs });
  }

  /** Runs interpreter work on what is left of the compute time. */
  private compute<T>(work: () => T): T {
    const startedAt = performance.now();

    this.deadline = startedAt + this.remainingMs;

    try {
      return work();
    } finally {
      this.remainingMs -= performance.now() - startedAt;
    }
  }

  private installPrelude(functions: readonly string[]): QuickJSHandle {
    const { vm } = this;
    const callHost = vm.newFunction('call', (path, json) =>
      this.requestCall(vm.getString(path), vm.getString(json))
    );
    const writeLog = vm.newFunction('log', (line) => this.writeLog(vm.getString(line)));
    const names = vm.unwrapResult(vm.evalCode(`(${JSON.stringify(functions)})`));
    const install = vm.unwrapResult(vm.evalCode(prelude, 'study.js'));

    return vm.unwrapResult(vm.callFunction(install, vm.undefined, callHost, writeLog, names));
  }

  /** Asks the host and gives the code a promise that `answer` settles. */
  private requestCall(path: string, json: string): QuickJSHandle {
    const id = this.callCount++;
    const promise = this.vm.newPromise();

    this.pendingCalls.set(id, promise);
    this.send({ type: 'call', id, path, json });

    return promise.handle;
  }

  private writeLog(line: string) {
    this.logs = `${this.logs}${line}\n`.slice(0, this.limits.logCharacters);
  }

  private callError(kind: string, message: string): QuickJSHandle {
    const error = this.vm.newError({ name: 'StudyError', message });

    this.vm.setProp(error, 'kind', this.vm.newString(kind));

    return error;
  }
}

function describeError(thrown: unknown): SandboxError {
  if (typeof thrown !== 'object' || thrown === null)
    return { name: 'Error', message: String(thrown), stack: '' };

  const { name, message, stack } = thrown as Record<string, unknown>;

  return {
    name: typeof name === 'string' ? name : 'Error',
    message: typeof message === 'string' ? message : JSON.stringify(thrown),
    stack: submittedLines(stack)
  };
}

/** Keeps the stack lines that point into the submitted code. */
function submittedLines(stack: unknown): string {
  if (typeof stack !== 'string') return '';

  return stack
    .split('\n')
    .filter((line) => line.includes(codeFile))
    .slice(0, stackLines)
    .join('\n');
}
