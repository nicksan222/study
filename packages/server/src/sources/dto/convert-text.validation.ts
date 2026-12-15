/** Rules for text conversion requests. */
export class ConvertTextValidation {
  private constructor() {}

  /** Text to convert contains at least one non-whitespace character. */
  static hasVisibleText(text: string): boolean {
    return text.trim().length > 0;
  }
}
