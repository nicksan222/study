/** Rules for the inputs of the sync contract. */
export class SyncValidation {
  private constructor() {}

  /** The sides a conflict can be settled for: take the cloud copy, or keep this library. */
  static readonly resolutions = ['pull', 'push'] as const;

  /** A provider id is a lowercase slug, as every registered provider's is. */
  static providerId(value: string): boolean {
    return /^[a-z0-9][a-z0-9-]*$/.test(value);
  }
}
