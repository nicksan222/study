/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Stands in for `node:async_hooks` inside a Web Worker.                              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Keeps an `AsyncLocalStorage` store for the synchronous extent of `run`.                │
 * │ - Runs `AsyncResource` scopes in place, which is all Nest's interceptor chain needs.     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Browsers do not propagate context across `await`. Nest workflow step frames and          │
 * │ resilience attempt scopes read their store after an `await`, and find none here.         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

type Work<Result> = (...values: any[]) => Result;

export class AsyncLocalStorage<Store> {
  private stores: Store[] = [];

  run<Result>(store: Store, work: Work<Result>, ...values: unknown[]): Result {
    this.stores.push(store);

    try {
      return work(...values);
    } finally {
      this.stores.pop();
    }
  }

  exit<Result>(work: Work<Result>, ...values: unknown[]): Result {
    const saved = this.stores;

    this.stores = [];

    try {
      return work(...values);
    } finally {
      this.stores = saved;
    }
  }

  getStore(): Store | undefined {
    return this.stores.at(-1);
  }

  enterWith(store: Store): void {
    this.stores.push(store);
  }

  disable(): void {
    this.stores = [];
  }

  static bind<Bound>(work: Bound): Bound {
    return work;
  }

  static snapshot() {
    return <Result>(work: Work<Result>, ...values: unknown[]) => work(...values);
  }
}

export class AsyncResource {
  runInAsyncScope<Result>(work: Work<Result>, self?: unknown, ...values: unknown[]): Result {
    return work.apply(self, values);
  }

  bind<Bound>(work: Bound): Bound {
    return work;
  }

  static bind<Bound>(work: Bound): Bound {
    return work;
  }

  emitDestroy(): this {
    return this;
  }
}
