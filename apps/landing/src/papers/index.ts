// The open-access papers the landing's samples are made from. Every source the copy cites is a
// verbatim quote from one of them; `cite` fails the build when a quote is not in the paper.

import pHacking from './p-hacking.json';
import type { Paper } from './paper.ts';
import reproducibleResearch from './reproducible-research.json';
import scientificComputing from './scientific-computing.json';
import statisticalTests from './statistical-tests.json';

export type { Paper } from './paper.ts';

export const papers = [pHacking, statisticalTests, reproducibleResearch, scientificComputing].map(
  (paper) => paper as Paper
);

/** A passage the copy points at: which paper, and the exact words. */
export type Source = { paper: string; quote: string };

export function paper(id: string): Paper {
  const found = papers.find((candidate) => candidate.id === id);

  if (!found) throw new Error(`no paper named ${id}`);

  return found;
}

/** How a paper is named in a list of sources: first author's surname, et al., year. */
export function byline(of: Paper): string {
  const surname = of.authors[0]?.split(' ').at(-1) ?? of.journal;

  return `${surname}${of.authors.length > 1 ? ' et al.' : ''} ${of.year}`;
}

/** The page a quote is printed on. A quote must sit inside one block, so it never spans pages. */
export function cite(source: Source): { paper: Paper; page: number } {
  const of = paper(source.paper);
  const block = of.blocks.find((candidate) => candidate.text.includes(source.quote));

  if (!block) throw new Error(`${source.paper} does not contain “${source.quote}”`);

  return { paper: of, page: block.page };
}
