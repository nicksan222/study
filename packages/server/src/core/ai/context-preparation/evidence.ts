import { StudyError } from '../../../api/errors.ts';
import { splitTextRanges } from './planner.ts';

// Corpus limits count UTF-16 code units; serialized search replies count UTF-8 bytes.
const maxCorpusChars = 1_000_000;

const maxPassages = 10_000;

const maxQuoteChars = 1000;

const maxSearchBytes = 32_000;

const encoder = new TextEncoder();

export interface CapturedDocument<Reference> {
  readonly key: string;
  readonly reference: Reference;
  readonly name: string;
  readonly quoteLimit?: number;
  readonly blocks: readonly { readonly text: string; readonly blockOrdinal?: number }[];
}

export interface EvidencePassage<Reference> {
  readonly marker: number;
  readonly reference: Reference;
  readonly blockOrdinal: number;
  readonly name: string;
  readonly quote: string;
}

export interface EvidenceHit {
  readonly id: string;
  readonly name: string;
  readonly text: string;
}

export interface Citation<Reference> {
  readonly marker: number;
  readonly reference: Reference;
  readonly blockOrdinal: number;
  readonly quote: string;
}

export interface EvidenceCatalog<Reference> {
  search(query: string): EvidenceHit[];
  /** The passages `text` cites as `[n]`; each must exist and have been shown to the model. */
  citations(text: string): Citation<Reference>[];
}

/** Admitted passages and the markers the model has been shown. */
class EvidenceIndex<Reference> {
  private readonly entries = new Map<number, EvidencePassage<Reference>>();
  private readonly exposed = new Set<number>();
  private corpusChars = 0;

  get size(): number {
    return this.entries.size;
  }

  addPassages(
    passages: readonly EvidencePassage<Reference>[],
    initiallyExposed: boolean | ReadonlySet<number> = false
  ): void {
    if (this.entries.size + passages.length > maxPassages)
      throw new StudyError('not_enough', 'Selected evidence exceeds the passage count bound');

    const pending = new Set<number>();
    let addedChars = 0;

    for (const entry of passages) {
      this.admit(entry);

      if (this.entries.has(entry.marker) || pending.has(entry.marker))
        throw new StudyError('invalid_input', 'Evidence markers must be unique');

      pending.add(entry.marker);
      addedChars += entry.quote.length;
    }

    if (this.corpusChars + addedChars > maxCorpusChars)
      throw new StudyError('not_enough', 'Selected evidence exceeds the corpus character bound');

    for (const entry of passages) {
      this.entries.set(entry.marker, { ...entry });

      if (
        initiallyExposed === true ||
        (typeof initiallyExposed !== 'boolean' && initiallyExposed.has(entry.marker))
      )
        this.exposed.add(entry.marker);
    }

    this.corpusChars += addedChars;
  }

  readonly search = (query: string): EvidenceHit[] => {
    const terms = query.slice(0, 1000).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 32);

    if (!terms.length) return [];

    const ranked = [...this.entries.values()].map((entry) => {
      const quote = entry.quote.toLowerCase();

      return { entry, score: terms.filter((term) => quote.includes(term)).length };
    });

    ranked.sort((a, b) => b.score - a.score || a.entry.marker - b.entry.marker);

    const hits: EvidenceHit[] = [];

    for (const { entry, score } of ranked) {
      if (score === 0 || hits.length === 10) break;

      const hit = {
        id: String(entry.marker),
        name: entry.name,
        text: `[${entry.marker}] ${entry.quote}`
      };

      if (encoder.encode(JSON.stringify([...hits, hit])).byteLength > maxSearchBytes) break;

      hits.push(hit);
      this.exposed.add(entry.marker);
    }

    return hits;
  };

  readonly citations = (text: string): Citation<Reference>[] => {
    const markers = new Set(Array.from(text.matchAll(/\[(\d+)\]/g), (match) => Number(match[1])));

    return [...markers].map((marker) => {
      const entry = this.entries.get(marker);

      if (!entry || !this.exposed.has(marker))
        throw new StudyError('invalid_input', 'Output cites unavailable evidence');

      return {
        marker,
        reference: entry.reference,
        blockOrdinal: entry.blockOrdinal,
        quote: entry.quote
      };
    });
  };

  private admit(entry: EvidencePassage<Reference>): void {
    if (!Number.isInteger(entry.marker) || entry.marker < 1 || entry.marker > 0xffff_ffff)
      throw new StudyError('invalid_input', 'Evidence marker must be a positive uint32');

    if (!Number.isSafeInteger(entry.blockOrdinal) || entry.blockOrdinal < 0)
      throw new StudyError('invalid_input', 'Evidence ordinal must be a nonnegative integer');

    if (entry.quote.length > maxQuoteChars || entry.name.length > 200)
      throw new StudyError('invalid_input', 'Evidence passage exceeds its text bounds');
  }
}

/** Explicit exposure authorizes passages already supplied to an earlier processing step. */
export function createPassageEvidenceCatalog<Reference>(
  entries: readonly EvidencePassage<Reference>[],
  options?: { readonly initiallyExposed?: boolean | ReadonlySet<number> }
): EvidenceCatalog<Reference> {
  const index = new EvidenceIndex<Reference>();

  index.addPassages(entries, options?.initiallyExposed);

  return { search: index.search, citations: index.citations };
}

function documentPassages<Reference>(
  document: CapturedDocument<Reference>,
  existingCount: number
): EvidencePassage<Reference>[] {
  const requestedQuoteChars = document.quoteLimit ?? maxQuoteChars;

  if (!Number.isSafeInteger(requestedQuoteChars) || requestedQuoteChars < 1)
    throw new StudyError('invalid_input', 'Evidence quote bound must be a positive integer');

  const quoteChars = Math.min(requestedQuoteChars, maxQuoteChars);
  const pending: EvidencePassage<Reference>[] = [];

  for (const [blockOrdinal, block] of document.blocks.entries()) {
    for (const range of splitTextRanges(block.text, quoteChars)) {
      const quote = block.text.slice(range.start, range.end);

      if (!quote.trim()) continue;

      if (existingCount + pending.length >= maxPassages)
        throw new StudyError('not_enough', 'Selected evidence exceeds the passage count bound');

      pending.push({
        marker: existingCount + pending.length + 1,
        reference: document.reference,
        blockOrdinal: block.blockOrdinal ?? blockOrdinal,
        name: document.name.slice(0, 200),
        quote
      });
    }
  }

  return pending;
}

/** Numbers captured blocks as citable passages; documents can be added while a run proceeds. */
export function createEvidenceCatalog<Reference>(
  documents: readonly CapturedDocument<Reference>[]
): EvidenceCatalog<Reference> & { addDocument(document: CapturedDocument<Reference>): void } {
  const index = new EvidenceIndex<Reference>();
  const seen = new Set<string>();
  let corpusChars = 0;

  function addDocument(document: CapturedDocument<Reference>): void {
    if (seen.has(document.key)) return;

    const addedChars = document.blocks.reduce((total, block) => total + block.text.length, 0);

    if (corpusChars + addedChars > maxCorpusChars)
      throw new StudyError('not_enough', 'Selected evidence exceeds the corpus character bound');

    const pending = documentPassages(document, index.size);

    // Admission commits only after every block passes, keeping earlier markers stable.
    index.addPassages(pending);
    seen.add(document.key);
    corpusChars += addedChars;
  }

  for (const document of documents) addDocument(document);

  return { addDocument, search: index.search, citations: index.citations };
}
