/** Installs process shutdown handlers before announcing the listener addresses. */
export function announceReady(
  addresses: Readonly<Record<string, string>>,
  close: () => Promise<void>
): void {
  let stopping = false;

  function stop(): void {
    if (stopping) return;

    stopping = true;
    void close()
      .catch((error: unknown) => {
        process.stderr.write(`${String(error)}\n`);
        process.exitCode = 1;
      })
      .finally(() => process.stdin.destroy());
  }

  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, stop);

  process.stdin.once('end', stop);
  process.stdin.resume();
  process.stdout.write(`${JSON.stringify(addresses)}\n`);
}
