/** Rules for page transform, merge and study notes requests. */
import type { ContentInput } from '../../api/inputs.ts';
import { contentInputKey } from '../../api/inputs.ts';

export class TransformPageValidation {
  private constructor() {}

  /** A request lists each operation or page version at most once. */
  static distinctValues(values: readonly unknown[]): boolean {
    return new Set(values).size === values.length;
  }

  /** A study notes request names each content input at most once. */
  static distinctInputs(inputs: readonly ContentInput[]): boolean {
    return new Set(inputs.map(contentInputKey)).size === inputs.length;
  }
}
