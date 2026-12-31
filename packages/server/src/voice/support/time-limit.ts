/**
 * Runs `work` until `cancellation` or for at most `limitMs`. Work stopped by the limit fails with
 * `expired()`, so running out of time is never taken for a cancellation.
 */
export async function withinTime<T>(
  limitMs: number,
  cancellation: AbortSignal,
  work: (signal: AbortSignal) => Promise<T>,
  expired: () => Error
): Promise<T> {
  const limit = AbortSignal.timeout(limitMs);

  try {
    return await work(AbortSignal.any([cancellation, limit]));
  } catch (error) {
    if (limit.aborted && !cancellation.aborted) throw expired();

    throw error;
  }
}
