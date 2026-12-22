/** A browser timer with the methods of a Node timer. It converts to the browser's own ID. */
class WebTimer {
  readonly #id: number;

  #referenced = true;

  constructor(id: number) {
    this.#id = id;
  }

  /** A worker lives until it is terminated, so a reference only records what was asked. */
  ref(): this {
    this.#referenced = true;

    return this;
  }

  unref(): this {
    this.#referenced = false;

    return this;
  }

  hasRef(): boolean {
    return this.#referenced;
  }

  /** `clearTimeout` and `clearInterval` convert their argument to a number. */
  [Symbol.toPrimitive](): number {
    return this.#id;
  }
}

type StartTimer = (...input: Parameters<typeof setTimeout>) => unknown;

function withNodeTimers(start: StartTimer) {
  return (...input: Parameters<typeof setTimeout>) => {
    const timer = start(...input);

    return typeof timer === 'number' ? new WebTimer(timer) : timer;
  };
}

/**
 * Makes `setTimeout` and `setInterval` return timers with `ref` and `unref`, which
 * `@nestjs/workflows` calls on every lease and step timer and offers no way to replace.
 * Timers that are already objects are returned as they are.
 */
export function installNodeTimers(): void {
  Object.assign(globalThis, {
    setTimeout: withNodeTimers(globalThis.setTimeout),
    setInterval: withNodeTimers(globalThis.setInterval)
  });
}
