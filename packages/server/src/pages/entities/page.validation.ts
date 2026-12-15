/** Rules for authored page content. */
export class PageValidation {
  private constructor() {}

  /** Authored page content contains at least one block. */
  static hasBlocks(document: { blocks: readonly unknown[] }): boolean {
    return document.blocks.length > 0;
  }
}
