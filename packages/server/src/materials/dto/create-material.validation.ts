import { contentInputKey } from '../../api/inputs.ts';
import type { ContentInput } from '../../api/inputs.ts';

/** Rules for creating materials and material versions. */
export class CreateMaterialValidation {
  private constructor() {}

  /** A material version lists each content input and each parent version at most once. */
  static uniqueLinks(links: {
    inputs?: readonly ContentInput[];
    parents?: readonly bigint[];
  }): boolean {
    return (
      (links.inputs === undefined ||
        new Set(links.inputs.map(contentInputKey)).size === links.inputs.length) &&
      (links.parents === undefined || new Set(links.parents).size === links.parents.length)
    );
  }
}
