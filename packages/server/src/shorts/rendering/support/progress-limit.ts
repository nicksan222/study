/**
 * Runs `work` for as long as it keeps calling `progressed`. After `limitMs` without a call it is
 * stopped and this fails with `stalled()`, even when the work never notices that it was stopped.
 */
export async function whileProgressing<T>(
  limitMs: number,
  cancellation: AbortSignal,
  work: (signal: AbortSignal, progressed: () => void) => Promise<T>,
  stalled: () => Error
): Promise<T> {
  const stop = new AbortController();
  const givenUp = Promise.withResolvers<never>();
  const giveUp = () => {
    givenUp.reject(stalled());
    stop.abort();
  };
  let limit = setTimeout(giveUp, limitMs);
  const progressed = () => {
    clearTimeout(limit);
    limit = setTimeout(giveUp, limitMs);
  };

  try {
    return await Promise.race([
      work(AbortSignal.any([cancellation, stop.signal]), progressed),
      givenUp.promise
    ]);
  } finally {
    clearTimeout(limit);
  }
}
