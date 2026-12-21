/** Rules for the inputs of the sync contract. */
export class SyncValidation {
  private constructor() {}

  /** A provider id is a lowercase slug, as every registered provider's is. */
  static providerId(value: string): boolean {
    return /^[a-z0-9][a-z0-9-]*$/.test(value);
  }
}
