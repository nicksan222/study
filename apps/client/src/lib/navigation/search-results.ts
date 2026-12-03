import type { ProjectId } from '@study/contracts';

import type { SearchResults } from '../study-client/types';
import { projectSearch } from './search-project';

type Hit = SearchResults['hits'][number];

/** Search results navigate to their owning domain; learning hits preserve exact versions. */

export function searchResultLocation(hit: Hit, project?: ProjectId) {
  const search = projectSearch(project);
  const target = hit.target;

  switch (target.type) {
    case 'project':
      return { to: '/home', search: { project: String(target.id) } } as const;
    case 'note':
      return {
        to: '/notes/$noteId',
        params: { noteId: target.noteId },
        search
      } as const;
    case 'page':
      return {
        to: '/practice/study-notes/$pageId',
        params: { pageId: String(target.pageId) },
        search
      } as const;
    case 'source':
      return {
        to: '/sources/$sourceId',
        params: { sourceId: String(target.sourceId) },
        search
      } as const;
    case 'material':
    case 'question':
      return {
        to: '/materials/$materialId',
        params: { materialId: String(target.materialId) },
        search: { ...search, version: String(target.versionId) }
      } as const;
  }
}

const excerptLead = 20;

const excerptLength = 40;

/** Cuts an excerpt to one line around the first query word it contains, marking trimmed ends. */
export function searchExcerpt(text: string, query: string) {
  const lower = text.toLocaleLowerCase();
  const found = query
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({ at: lower.indexOf(word), length: word.length }))
    .filter((word) => word.at >= 0)
    .sort((left, right) => left.at - right.at)[0];

  if (!found) return { before: '', match: '', after: text };

  const end = found.at + found.length;
  const space = text.indexOf(' ', found.at - excerptLead);
  const start =
    found.at <= excerptLead
      ? 0
      : space >= 0 && space < found.at
        ? space + 1
        : found.at - excerptLead;
  const room = Math.max(0, excerptLength - (end - start));
  const cut = end + room >= text.length ? text.length : text.lastIndexOf(' ', end + room);
  const stop = cut > end ? cut : Math.min(text.length, end + room);

  return {
    before: `${start > 0 ? '…' : ''}${text.slice(start, found.at)}`,
    match: text.slice(found.at, end),
    after: `${text.slice(end, stop).trimEnd()}${stop < text.length ? '…' : ''}`
  };
}

export function searchResultKey(hit: Hit) {
  const target = hit.target;
  const id =
    target.type === 'project'
      ? target.id
      : target.type === 'note'
        ? target.noteId
        : target.type === 'page'
          ? target.pageId
          : target.type === 'source'
            ? target.sourceId
            : target.materialId;

  return `${target.type}:${id}:${hit.at}:${hit.excerpt ?? ''}`;
}
