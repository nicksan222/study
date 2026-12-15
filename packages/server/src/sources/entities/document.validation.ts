/** Rules for canonical documents of anchored blocks. */
import { noteIdSchema } from '../../api/ids.ts';

const externalProtocols = ['http:', 'https:', 'mailto:'];

const noteRoute = /^\/note\/([1-9][0-9]{0,18})(?:#[A-Za-z0-9%_.!~*'()-]*)?$/;

export class DocumentValidation {
  private constructor() {}

  /** An external URL parses and uses the HTTP, HTTPS or mailto protocol. */
  static externalUrl(value: string): boolean {
    try {
      return externalProtocols.includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }

  /** A document link is a safe external URL or an exact local note route. */
  static documentHref(value: string): boolean {
    const note = noteRoute.exec(value);

    return note
      ? noteIdSchema.safeParse(BigInt(note[1]!)).success
      : DocumentValidation.externalUrl(value);
  }

  /** A time anchor never ends before it starts. */
  static timeEndsAfterStart(anchor: { startMs: number; endMs: number }): boolean {
    return anchor.endMs >= anchor.startMs;
  }

  /** A text anchor's line range and byte range are each ordered. */
  static orderedTextRange(anchor: {
    lineStart: number;
    lineEnd: number;
    start: number;
    end: number;
  }): boolean {
    return anchor.lineEnd >= anchor.lineStart && anchor.end >= anchor.start;
  }

  /** List items start at depth zero and nest at most one level deeper than their predecessor. */
  static listNesting(items: readonly { depth: number }[]): boolean {
    return items.every(
      (item, index) => item.depth <= (index === 0 ? 0 : items[index - 1]!.depth + 1)
    );
  }

  /** A block's kind matches its content type and its text is the content's canonical projection. */
  static consistentBlock<Content extends { type: string }>(
    canonicalText: (content: Content) => string
  ) {
    return (block: { kind: string; content: Content; text: string }): boolean =>
      block.kind === block.content.type && block.text === canonicalText(block.content);
  }

  /** Every block of a document has a distinct ID. */
  static uniqueBlockIds(blocks: readonly { id: string }[]): boolean {
    return new Set(blocks.map((block) => block.id)).size === blocks.length;
  }
}
