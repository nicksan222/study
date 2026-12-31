import type { PageId, PageVersionId } from '#api/ids';
import type { ContentInput } from '#api/inputs';

/** Something a subject's shorts can be made from, as it reads today. */
export type MaterialCandidate =
  | Extract<ContentInput, { kind: 'source' }>
  | (Extract<ContentInput, { kind: 'page' }> & { readonly pageId: PageId });

/**
 * The candidates in the order they should be used: those no request has used yet, then the ones
 * whose last use is longest ago. Candidates that tie keep the order they were given in.
 *
 * @param earlier The inputs of the subject's requests, newest first.
 * @param pageOf The page each version belongs to, since a page changes version when it is edited.
 */
export function leastUsedFirst(
  candidates: readonly MaterialCandidate[],
  earlier: readonly (readonly ContentInput[])[],
  pageOf: ReadonlyMap<PageVersionId, PageId>
): MaterialCandidate[] {
  const requestsSince = new Map<string, number>();

  for (const [age, inputs] of earlier.entries())
    for (const input of inputs) {
      const key = usedKey(input, pageOf);

      if (key !== undefined && !requestsSince.has(key)) requestsSince.set(key, age);
    }

  const age = (candidate: MaterialCandidate) =>
    requestsSince.get(candidateKey(candidate)) ?? earlier.length;

  return candidates.toSorted((one, other) => age(other) - age(one));
}

const candidateKey = (candidate: MaterialCandidate) =>
  candidate.kind === 'source' ? `source:${candidate.sourceId}` : `page:${candidate.pageId}`;

function usedKey(input: ContentInput, pageOf: ReadonlyMap<PageVersionId, PageId>) {
  if (input.kind === 'source') return `source:${input.sourceId}`;

  const page = input.kind === 'page' ? pageOf.get(input.versionId) : undefined;

  return page === undefined ? undefined : `page:${page}`;
}
