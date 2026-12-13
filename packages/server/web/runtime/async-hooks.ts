/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Stands in for `node:async_hooks` inside a Web Worker.                              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Keeps an `AsyncLocalStorage` store for the synchronous extent of `run`, and restores   │
 * │   the outer store when `run` returns or throws.                                          │
 * │ - Runs `AsyncResource` scopes in place, which is all Nest's interceptor chain needs.     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Browsers do not propagate context across `await`, so a store read after one is empty.    │
 * │ Nothing the worker runs needs more: Nest workflow step frames only refuse `ctx` calls    │
 * │ made inside a step, Study gives every workflow start and signal an explicit id, and its  │
 * │ resilience policies get their signal explicitly or have no abortable attempt to inherit. │
 * │ Nest observe, which would need it, is not installed in the worker.                       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

type Work<Result> = (...values: any[]) => Result;

export class AsyncLocalStorage<Store> {
  private current?: Store;

  run<Result>(store: Store, work: Work<Result>, ...values: unknown[]): Result {
    return this.withStore(store, work, values);
  }

  exit<Result>(work: Work<Result>, ...values: unknown[]): Result {
    return this.withStore(undefined, work, values);
  }

  private withStore<Result>(
    store: Store | undefined,
    work: Work<Result>,
    values: unknown[]
  ): Result {
    const saved = this.current;

    this.current = store;

    try {
      return work(...values);
    } finally {
      this.current = saved;
    }
  }

  getStore(): Store | undefined {
    return this.current;
  }

  enterWith(store: Store): void {
    this.current = store;
  }

  disable(): void {
    this.current = undefined;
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
