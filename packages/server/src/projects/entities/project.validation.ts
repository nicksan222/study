/** Rules for project identity and icons. */
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

const monogramCharacters = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*$/u;

export class ProjectValidation {
  private constructor() {}

  /** Accepts one to three visible letter or number graphemes without surrounding whitespace. */
  static monogram(value: string): boolean {
    return (
      value === value.trim() &&
      monogramCharacters.test(value) &&
      ProjectValidation.graphemeCount(value) >= 1 &&
      ProjectValidation.graphemeCount(value) <= 3 &&
      value.length <= 24
    );
  }

  private static graphemeCount(value: string): number {
    return Array.from(graphemes.segment(value)).length;
  }
}
