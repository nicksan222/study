/** Fields the rule of a page of shorts reads. */
type ShortsPage = { order?: 'newest' | 'oldest'; before?: unknown; after?: unknown };

/** Rules for reading the shorts. */
export class ShortsValidation {
  private constructor() {}

  /** Each order continues with its own cursor; the other one would silently mean nothing. */
  static cursorOfItsOrder({ order, before, after }: ShortsPage): boolean {
    return (order === 'oldest' ? before : after) === undefined;
  }
}
