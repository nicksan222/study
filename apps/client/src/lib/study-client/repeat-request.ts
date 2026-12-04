/** Runs serialized periodic transport work until its owner releases it. */
export function repeatRequest(action: () => Promise<void>, intervalMs: number): () => void {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    if (controller.signal.aborted) return;

    timer = setTimeout(() => {
      void action()
        .catch(() => undefined)
        .then(schedule);
    }, intervalMs);
  };

  schedule();

  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
