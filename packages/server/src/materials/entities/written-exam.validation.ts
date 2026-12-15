/** Rules for written examination text. */
export class WrittenExamValidation {
  private constructor() {}

  /** Written exam text contains at least one non-whitespace character. */
  static notBlank(text: string): boolean {
    return text.trim().length > 0;
  }
}
