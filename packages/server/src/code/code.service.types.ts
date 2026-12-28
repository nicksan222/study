/** What the model reads about a run. Mistakes are results it can correct. */
export type CodeResult = {
  /** Functions that changed data, whatever the status. */
  readonly changes: readonly string[];
  readonly logs: string;
} & (
  | {
      readonly status: 'done';
      /** The returned value as JSON, cut when `truncated`. */
      readonly result: string;
      readonly truncated: boolean;
    }
  | { readonly status: 'failed'; readonly error: string }
);
