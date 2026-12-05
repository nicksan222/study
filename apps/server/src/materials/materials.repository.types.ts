/** One workflow run started by an event of a correlation. */
export interface CorrelatedRun {
  readonly id: string;
  readonly workflow: string;
  readonly status: string;
  readonly cancelRequested: boolean;
}
