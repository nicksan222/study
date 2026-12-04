type Cleanup = () => unknown | Promise<unknown>;

type Managed = { close(): void | Promise<void> };

type TestResources = {
  defer(cleanup: Cleanup): void;
  manage<T extends Managed>(resource: T): T;
  acquire<T extends Managed>(create: () => Promise<T>): Promise<T>;
  move(): TestResources;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
};

/** Preserve synchronous close behavior and retry a failed deliberate early close at teardown. */
function ownClose<T extends Managed>(resource: T): T {
  const close = resource.close.bind(resource);
  let closed = false;
  let pending: Promise<void> | undefined;

  resource.close = (() => {
    if (closed) return;

    if (pending) return pending;

    const result = close();

    if (result) {
      pending = result.then(
        () => {
          closed = true;
          pending = undefined;
        },
        (error: unknown) => {
          pending = undefined;

          throw error;
        }
      );

      return pending;
    }

    closed = true;
  }) as T['close'];

  return resource;
}

/** LIFO fixture ownership, including partial setup failures and deliberate early closes. */
export function createTestResources(stack = new AsyncDisposableStack()): TestResources {
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= stack.disposeAsync().finally(() => {
      closing = undefined;
    }));

  return {
    defer: (cleanup: Cleanup) =>
      stack.defer(async () => {
        await cleanup();
      }),
    manage<T extends Managed>(resource: T): T {
      const owned = ownClose(resource);

      stack.defer(() => owned.close());

      return owned;
    },
    async acquire<T extends Managed>(create: () => Promise<T>): Promise<T> {
      if (stack.disposed) throw new ReferenceError('Test resources are disposed');

      const pending = Promise.resolve().then(create).then(ownClose);
      const outcome = pending.catch(() => undefined);

      stack.defer(async () => {
        const resource = await outcome;

        await resource?.close();
      });
      const resource = await pending;

      if (stack.disposed)
        throw new ReferenceError('Test resources were disposed during acquisition');

      return resource;
    },
    close,
    move: () => createTestResources(stack.move()),
    [Symbol.asyncDispose]: close
  };
}

function temporaryRoot(executable: boolean | undefined) {
  if (executable && process.platform === 'linux') return '/tmp';

  const root = Bun.env.TMPDIR ?? Bun.env.TEMP ?? Bun.env.TMP ?? '/tmp';

  return root.replace(/[\\/]+$/, '');
}

async function remove(path: string, attempts: number) {
  for (let attempt = 1; ; attempt++) {
    const { exitCode, stderr } = await Bun.$`rm -rf ${path}`.nothrow().quiet();

    if (exitCode === 0) return;

    if (attempt >= attempts)
      throw new Error(`Could not remove temporary directory ${path}: ${stderr.toString()}`);

    await Bun.sleep(100);
  }
}

/** Scoped fixture storage; executable files avoid Linux CI's noexec SQLite TMPDIR. */
export async function temporaryDirectory(
  options: {
    executable?: boolean;
    directory?: string;
    prefix?: string;
    waitForWindowsHandles?: boolean;
  } = {}
) {
  const root = options.directory ?? temporaryRoot(options.executable);
  const path = `${root}/${options.prefix ?? 'study-test-'}${crypto.randomUUID()}`;

  await Bun.$`mkdir -p ${root}`.quiet();
  await Bun.$`mkdir ${path}`.quiet();

  // WebView2 can release profile files after the owning application has exited.
  const attempts = options.waitForWindowsHandles && process.platform === 'win32' ? 31 : 1;

  return { path, [Symbol.asyncDispose]: () => remove(path, attempts) };
}
