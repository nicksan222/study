/** Rules for material history retention contracts. */
export class MaterialHistoryValidation {
  private constructor() {}

  /** A history operation names each material version at most once. */
  static uniqueVersionIds(ids: readonly bigint[]): boolean {
    return new Set(ids).size === ids.length;
  }
}
