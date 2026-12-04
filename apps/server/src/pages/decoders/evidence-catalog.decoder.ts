import { StudyError } from '@study/contracts';

// Corpus limits count UTF-16 code units; serialized search replies count UTF-8 bytes.
const maxCorpusChars = 1_000_000;

const maxPassages = 10_000;

const maxQuoteChars = 1000;

const maxSearchBytes = 32_000;

const encoder = new TextEncoder();

export interface CapturedEvidence<Reference> {
  readonly key: string;
  readonly reference: Reference;
  readonly name: string;
  readonly quoteLimit?: number;
  readonly blocks: readonly { readonly text: string; readonly blockOrdinal: number }[];
}

interface Passage<Reference> {
  readonly marker: number;
  readonly reference: Reference;
  readonly blockOrdinal: number;
  readonly name: string;
  readonly quote: string;
}

export interface EvidenceCitation<Reference> {
  readonly marker: number;
  readonly reference: Reference;
  readonly blockOrdinal: number;
  readonly quote: string;
}

/** Splits `text` into ranges of at most `maxChars`, never between a surrogate pair. */
function textRanges(text: string, maxChars: number) {
  const ranges: { start: number; end: number }[] = [];
  let start = 0;

  do {
    let end = Math.min(text.length, start + maxChars);

    if (
      end < text.length &&
      end > start &&
      /[\uD800-\uDBFF]/.test(text[end - 1]!) &&
      /[\uDC00-\uDFFF]/.test(text[end]!)
    )
      end -= 1;

    if (start < text.length && end === start)
      throw new StudyError('not_enough', 'Selected evidence cannot be split into passages');

    ranges.push({ start, end });
    start = end;
  } while (start < text.length);

  return ranges;
}

/**
 * Numbers captured passages as citable `[n]` markers. Search exposes passages to the model, and
 * output may cite only passages it was shown.
 */
export class EvidenceCatalog<Reference> {
  private readonly passages = new Map<number, Passage<Reference>>();
  private readonly exposed = new Set<number>();
  private readonly seen = new Set<string>();
  private corpusChars = 0;

  add(evidence: CapturedEvidence<Reference>): void {
    if (this.seen.has(evidence.key)) return;

    const addedChars = evidence.blocks.reduce((total, block) => total + block.text.length, 0);

    if (this.corpusChars + addedChars > maxCorpusChars)
      throw new StudyError('not_enough', 'Selected evidence exceeds the corpus character bound');

    const quoteChars = Math.min(evidence.quoteLimit ?? maxQuoteChars, maxQuoteChars);
    const pending: Passage<Reference>[] = [];

    for (const block of evidence.blocks)
      for (const range of textRanges(block.text, quoteChars)) {
        const quote = block.text.slice(range.start, range.end);

        if (!quote.trim()) continue;

        if (this.passages.size + pending.length >= maxPassages)
          throw new StudyError('not_enough', 'Selected evidence exceeds the passage count bound');

        pending.push({
          marker: this.passages.size + pending.length + 1,
          reference: evidence.reference,
          blockOrdinal: block.blockOrdinal,
          name: evidence.name.slice(0, 200),
          quote
        });
      }

    for (const passage of pending) this.passages.set(passage.marker, passage);

    this.seen.add(evidence.key);
    this.corpusChars += addedChars;
  }

  search(query: string): { id: string; name: string; text: string }[] {
    const terms = query.slice(0, 1000).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 32);

    if (!terms.length) return [];

    const ranked = [...this.passages.values()].map((passage) => {
      const quote = passage.quote.toLowerCase();

      return { passage, score: terms.filter((term) => quote.includes(term)).length };
    });

    ranked.sort((a, b) => b.score - a.score || a.passage.marker - b.passage.marker);

    const hits: { id: string; name: string; text: string }[] = [];

    for (const { passage, score } of ranked) {
      if (score === 0 || hits.length === 10) break;

      const hit = {
        id: String(passage.marker),
        name: passage.name,
        text: `[${passage.marker}] ${passage.quote}`
      };

      if (encoder.encode(JSON.stringify([...hits, hit])).byteLength > maxSearchBytes) break;

      hits.push(hit);
      this.exposed.add(passage.marker);
    }

    return hits;
  }

  /** The passages `text` cites as `[n]`; each must exist and have been shown to the model. */
  citations(text: string): EvidenceCitation<Reference>[] {
    const markers = new Set(Array.from(text.matchAll(/\[(\d+)\]/g), (match) => Number(match[1])));

    return [...markers].map((marker) => {
      const passage = this.passages.get(marker);

      if (!passage || !this.exposed.has(marker))
        throw new StudyError('invalid_input', 'Output cites unavailable evidence');

      return {
        marker,
        reference: passage.reference,
        blockOrdinal: passage.blockOrdinal,
        quote: passage.quote
      };
    });
  }
}
