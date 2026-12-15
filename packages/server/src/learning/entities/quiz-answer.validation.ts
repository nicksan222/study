/** Rules for submitted quiz answers. */
export class QuizAnswerValidation {
  private constructor() {}

  /** An ordering answer places each item exactly once. */
  static uniqueOrderingItems(ids: readonly bigint[]): boolean {
    return new Set(ids).size === ids.length;
  }

  /** A matching answer pairs each term and each definition at most once. */
  static oneToOneAssociations(
    associations: readonly { termId: unknown; definitionId: unknown }[]
  ): boolean {
    return (
      new Set(associations.map((association) => association.termId)).size === associations.length &&
      new Set(associations.map((association) => association.definitionId)).size ===
        associations.length
    );
  }
}
