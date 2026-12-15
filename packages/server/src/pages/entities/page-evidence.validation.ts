/** Rules for retained annotation and citation evidence. */
export class PageEvidenceValidation {
  private constructor() {}

  /** An annotated range never ends before it starts. */
  static orderedRange(range: { start: number; end: number }): boolean {
    return range.end >= range.start;
  }
}
