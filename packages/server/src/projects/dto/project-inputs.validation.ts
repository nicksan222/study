/** Rules for project names and other project inputs. */
export class ProjectInputsValidation {
  private constructor() {}

  /** A trimmed name of one to 100 characters, counted as code points. */
  static name(value: string): boolean {
    const length = [...value].length;

    return length >= 1 && length <= 100;
  }
}
