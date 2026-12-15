/** Rules for derived study notes. */
export class MaterialStudyNotesValidation {
  private constructor() {}

  /** A study note cites each passage marker at most once. */
  static uniqueMarkers(markers: readonly number[]): boolean {
    return new Set(markers).size === markers.length;
  }
}
